import {
  createDoctorReporter,
  formatFinding,
  type DesignSystem,
  type Finding,
} from '@datarose/tailwindcss-doctor'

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
  #reporter: ReturnType<typeof createDoctorReporter>

  constructor({
    designSystem,
    files,
    readFile,
    analyze,
    write = (chunk) => process.stderr.write(chunk),
    cwd = process.cwd(),
  }: DoctorReporterOptions) {
    this.#reporter = createDoctorReporter({
      designSystem,
      files,
      readFile,
      analyze,
      cwd,
      onFinding: (finding) => write(`${formatFinding(finding)}\n`),
      onError: (message) => write(`tailwindcss: doctor: ${message}\n`),
    })
  }

  setDesignSystem(designSystem: DesignSystem) {
    this.#reporter.setDesignSystem(designSystem)
  }

  async update(changedFiles?: string[]) {
    await this.#reporter.update(changedFiles)
  }
}
