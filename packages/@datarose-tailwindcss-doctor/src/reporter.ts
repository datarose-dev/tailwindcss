import fs from 'node:fs/promises'
import path from 'node:path'
import { analyzeSources as defaultAnalyze, type Source } from './engine'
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
  onFinding?: (finding: Finding) => void
  onError?: (message: string) => void
  cwd?: string
}

export interface DoctorReporter {
  setDesignSystem(designSystem: DesignSystem): void
  update(changedFiles?: string[]): Promise<void>
}

/**
 * Track class conflict findings across rebuilds.
 *
 * The reporter only reads files whose mtime or size changed, deduplicates
 * findings, and replaces a file's findings when it is re-analyzed. Read and
 * analysis errors are reported through `onError` and never thrown, so a doctor
 * failure cannot fail a build.
 */
export function createDoctorReporter(options: DoctorReporterOptions): DoctorReporter {
  let designSystem = options.designSystem
  let readFile = options.readFile ?? ((file: string) => fs.readFile(file, 'utf8'))
  let statFile = options.statFile ?? (options.readFile === undefined ? defaultStatFile : null)
  let analyze = options.analyze ?? defaultAnalyze
  let onFinding = options.onFinding ?? (() => {})
  let onError = options.onError ?? (() => {})
  let cwd = options.cwd ?? process.cwd()

  let findings = new Map<string, Finding[]>()
  let seen = new Map<string, string>()
  let stamps = new Map<string, string>()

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
    findings.delete(file)
    stamps.delete(file)
    for (let [key, owner] of seen) {
      if (owner === file) seen.delete(key)
    }
  }

  function warn(message: string) {
    onError(message)
  }

  async function updateFile(file: string) {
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

    let nextFindings: Finding[]
    try {
      nextFindings = analyze(designSystem, [{ file: name, source }])
    } catch (error) {
      warn(`could not analyze ${name}: ${errorMessage(error)}`)
      return
    }

    findings.set(name, nextFindings)
    if (stamp === null) {
      stamps.delete(name)
    } else {
      stamps.set(name, stamp)
    }

    let nextKeys = new Set(nextFindings.map(findingKey))
    for (let [key, owner] of seen) {
      if (owner === name && !nextKeys.has(key)) seen.delete(key)
    }

    for (let finding of nextFindings) {
      let key = findingKey(finding)
      if (seen.has(key)) continue
      seen.set(key, name)
      onFinding(finding)
    }
  }

  return {
    setDesignSystem(nextDesignSystem) {
      designSystem = nextDesignSystem
    },

    async update(changedFiles) {
      try {
        let files = changedFiles ?? resolveFiles()

        if (changedFiles === undefined) {
          let present = new Set(files.map((file) => display(file)))
          for (let file of new Set([...findings.keys(), ...stamps.keys()])) {
            if (!present.has(file)) remove(file)
          }
        }

        for (let file of files) {
          await updateFile(file)
        }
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
