export { analyzeGroups, analyzeSources, type AnalyzeOptions, type Source } from './engine'
export { formatFinding, formatJson, formatText } from './report'
export {
  createDoctorReporter,
  type DoctorAnalyze,
  type DoctorFileStat,
  type DoctorReporter,
  type DoctorReporterOptions,
} from './reporter'
export { scanSource, type ClassGroup } from './scanner'
export type { DesignSystem, Finding, Report, Rule, Severity } from './types'
