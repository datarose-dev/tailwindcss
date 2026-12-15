import { existsSync } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'
import { analyzeCss, isCssFile } from './css'
import { analyzeSource as defaultAnalyzeSource, type Source } from './engine'
import type { DesignSystem, Finding } from './types'

export interface DoctorFileStat {
  mtimeMs: number
  size: number
}

export type DoctorAnalyze = (designSystem: DesignSystem, sources: Source[]) => Finding[]

export interface DoctorReporterOptions {
  designSystem: DesignSystem
  files: string[] | (() => string[])
  readFile?: (file: string) => Promise<string>
  statFile?: (file: string) => Promise<DoctorFileStat | null>
  analyze?: DoctorAnalyze
  exists?: (path: string) => boolean
  resolvePath?: (fromFile: string, specifier: string) => string
  onFinding?: (finding: Finding) => void
  onError?: (message: string) => void
  cwd?: string
}

export interface DoctorReporter {
  setDesignSystem(designSystem: DesignSystem): void
  update(changedFiles?: string[]): Promise<void>
}

/**
 * Track doctor findings across rebuilds.
 *
 * The reporter only reads files whose mtime or size changed, deduplicates
 * findings, and replaces a file's findings when it is re-analyzed. CSS graph
 * checks run over the cached CSS sources so changes that affect another file
 * replace the old findings too. Read and analysis errors are reported through
 * `onError` and never thrown, so a doctor failure cannot fail a build.
 */
export function createDoctorReporter(options: DoctorReporterOptions): DoctorReporter {
  let designSystem = options.designSystem
  let readFile = options.readFile ?? ((file: string) => fs.readFile(file, 'utf8'))
  let statFile = options.statFile ?? (options.readFile === undefined ? defaultStatFile : null)
  let customAnalyze = options.analyze ?? null
  let onFinding = options.onFinding ?? (() => {})
  let onError = options.onError ?? (() => {})
  let cwd = options.cwd ?? process.cwd()
  let exists = options.exists ?? ((file: string) => existsSync(file))
  let resolvePath =
    options.resolvePath ??
    ((fromFile: string, specifier: string) => path.resolve(cwd, path.dirname(fromFile), specifier))

  let localFindings = new Map<string, Finding[]>()
  let usageByFile = new Map<string, Set<string>>()
  let cssSources = new Map<string, Source>()
  let cssFindings = new Map<string, Finding[]>()
  let cssDirty = false
  let stamps = new Map<string, string>()
  let seen = new Set<string>()

  function resolveFiles() {
    return typeof options.files === 'function' ? options.files() : options.files
  }

  function display(file: string) {
    let absolute = path.resolve(cwd, file)
    let relative = path.relative(cwd, absolute)

    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
      return file.split(path.sep).join('/')
    }

    return relative.split(path.sep).join('/')
  }

  function remove(file: string) {
    localFindings.delete(file)
    usageByFile.delete(file)
    cssSources.delete(file)
    cssFindings.delete(file)
    stamps.delete(file)
    cssDirty = true
  }

  function warn(message: string) {
    onError(message)
  }

  function recomputeCss() {
    let usedVariables = new Set<string>()
    for (let variables of usageByFile.values()) {
      for (let variable of variables) usedVariables.add(variable)
    }
    let next = new Map<string, Finding[]>()
    for (let finding of analyzeCss(designSystem, [...cssSources.values()], usedVariables, {
      exists,
      resolvePath,
    })) {
      let list = next.get(finding.file)
      if (list === undefined) next.set(finding.file, (list = []))
      list.push(finding)
    }
    cssFindings = next
    cssDirty = false
  }

  function reconcile() {
    let next = new Map<string, { owner: string; finding: Finding }>()
    let owners = new Set([...localFindings.keys(), ...cssFindings.keys()])
    for (let file of owners) {
      let findings = [...(localFindings.get(file) ?? []), ...(cssFindings.get(file) ?? [])]
      for (let finding of findings) {
        let key = findingKey(finding)
        if (!next.has(key)) next.set(key, { owner: file, finding })
      }
    }

    let nextSeen = new Set<string>()
    for (let [key, entry] of next) {
      nextSeen.add(key)
      if (!seen.has(key)) onFinding(entry.finding)
    }
    seen = nextSeen
  }

  async function updateFile(file: string): Promise<void> {
    let name = display(file)
    let stamp: string | null = null

    if (statFile !== null) {
      try {
        let stats = await statFile(file)
        if (stats === null) {
          remove(name)
          return
        }
        stamp = `${stats.mtimeMs}:${stats.size}`
        if (stamps.get(name) === stamp) return
      } catch (error) {
        if (isNotFound(error)) {
          remove(name)
        } else {
          warn(`could not read ${name}: ${errorMessage(error)}`)
        }
        return
      }
    }

    let source: string
    try {
      source = await readFile(file)
    } catch (error) {
      if (isNotFound(error)) {
        remove(name)
      } else {
        warn(`could not read ${name}: ${errorMessage(error)}`)
      }
      return
    }

    try {
      if (customAnalyze !== null) {
        localFindings.set(name, customAnalyze(designSystem, [{ file: name, source }]))
      } else {
        let analysis = defaultAnalyzeSource(designSystem, { file: name, source })
        localFindings.set(name, analysis.findings)
        usageByFile.set(name, analysis.usedVariables)
        if (isCssFile(name)) {
          cssSources.set(name, { file: name, source })
        } else {
          cssSources.delete(name)
        }
        cssDirty = true
      }
    } catch (error) {
      warn(`could not analyze ${name}: ${errorMessage(error)}`)
      return
    }

    if (stamp === null) {
      stamps.delete(name)
    } else {
      stamps.set(name, stamp)
    }
  }

  return {
    setDesignSystem(nextDesignSystem) {
      designSystem = nextDesignSystem
      cssDirty = true
    },

    async update(changedFiles) {
      try {
        let files = changedFiles ?? resolveFiles()

        if (changedFiles === undefined) {
          let present = new Set(files.map((file) => display(file)))
          let tracked = new Set([
            ...localFindings.keys(),
            ...stamps.keys(),
            ...cssSources.keys(),
            ...cssFindings.keys(),
            ...usageByFile.keys(),
          ])
          for (let file of tracked) {
            if (!present.has(file)) remove(file)
          }
        }

        for (let file of files) {
          await updateFile(file)
        }

        if (customAnalyze === null && cssDirty) recomputeCss()
        reconcile()
      } catch (error) {
        warn(`could not analyze sources: ${errorMessage(error)}`)
      }
    },
  }
}

async function defaultStatFile(file: string): Promise<DoctorFileStat> {
  let stats = await fs.stat(file)
  return { mtimeMs: stats.mtimeMs, size: stats.size }
}

function findingKey(finding: Finding) {
  return JSON.stringify([finding.file, finding.line, finding.rule, finding.classes])
}

function isNotFound(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error.code === 'ENOENT' || error.code === 'ENOTDIR')
  )
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}
