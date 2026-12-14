import {
  analyzeSources as defaultAnalyze,
  formatText,
  type DesignSystem,
  type Finding,
} from '@datarose/tailwindcss-doctor'
import fs from 'node:fs/promises'
import path from 'node:path'

export interface DoctorSource {
  file: string
  source: string
}

export type DoctorAnalyze = (designSystem: DesignSystem, sources: DoctorSource[]) => Finding[]

export interface DoctorReporterOptions {
  designSystem: DesignSystem
  files: string[] | (() => string[])
  readFile?: (file: string) => Promise<string>
  analyze?: DoctorAnalyze
  write?: (chunk: string) => void
  cwd?: string
}

/**
 * Reports class conflicts while watching. The compiler owns the design system
 * and the scanner owns the file list, so this reporter only reads sources that
 * changed and never parses CSS or globs files itself.
 */
export class DoctorReporter {
  #designSystem: DesignSystem
  #files: string[] | (() => string[])
  #readFile: (file: string) => Promise<string>
  #analyze: DoctorAnalyze
  #write: (chunk: string) => void
  #cwd: string
  #findings = new Map<string, Finding[]>()
  #seen = new Map<string, string>()

  constructor({
    designSystem,
    files,
    readFile = (file) => fs.readFile(file, 'utf8'),
    analyze = defaultAnalyze,
    write = (chunk) => process.stderr.write(chunk),
    cwd = process.cwd(),
  }: DoctorReporterOptions) {
    this.#designSystem = designSystem
    this.#files = files
    this.#readFile = readFile
    this.#analyze = analyze
    this.#write = write
    this.#cwd = cwd
  }

  setDesignSystem(designSystem: DesignSystem) {
    this.#designSystem = designSystem
  }

  async update(changedFiles?: string[]) {
    try {
      let files = changedFiles ?? this.#resolveFiles()

      if (changedFiles === undefined) {
        let present = new Set(files.map((file) => this.#display(file)))
        for (let file of this.#findings.keys()) {
          if (!present.has(file)) this.#remove(file)
        }
      }

      for (let file of files) {
        await this.#updateFile(file)
      }
    } catch (error) {
      this.#warn(`could not analyze sources: ${errorMessage(error)}`)
    }
  }

  async #updateFile(file: string) {
    let display = this.#display(file)
    let source: string

    try {
      source = await this.#readFile(file)
    } catch (error) {
      if (isNotFound(error)) {
        this.#remove(display)
      } else {
        this.#warn(`could not read ${display}: ${errorMessage(error)}`)
      }
      return
    }

    let findings: Finding[]
    try {
      findings = this.#analyze(this.#designSystem, [{ file: display, source }])
    } catch (error) {
      this.#warn(`could not analyze ${display}: ${errorMessage(error)}`)
      return
    }

    this.#findings.set(display, findings)

    for (let finding of findings) {
      let key = findingKey(finding)
      if (this.#seen.has(key)) continue
      this.#seen.set(key, display)
      this.#write(formatText([finding]))
    }
  }

  #resolveFiles() {
    return typeof this.#files === 'function' ? this.#files() : this.#files
  }

  #display(file: string) {
    let absolute = path.resolve(this.#cwd, file)
    let relative = path.relative(this.#cwd, absolute)

    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
      return file.split(path.sep).join('/')
    }

    return relative.split(path.sep).join('/')
  }

  #remove(file: string) {
    this.#findings.delete(file)
    for (let [key, owner] of this.#seen) {
      if (owner === file) this.#seen.delete(key)
    }
  }

  #warn(message: string) {
    this.#write(`tailwindcss: doctor: ${message}\n`)
  }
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
