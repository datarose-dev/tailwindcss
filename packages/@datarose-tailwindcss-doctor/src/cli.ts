import fs, { glob } from 'node:fs/promises'
import path from 'node:path'
import { readConfig } from './config'
import { loadDesignSystem } from './design-system'
import { analyzeGroups } from './engine'
import { formatJson, formatText } from './report'
import { scanSource } from './scanner'
import type { CliIo, FailOn, Finding, Format } from './types'

interface ParsedArgs {
  command?: string
  help: boolean
  css?: string
  content: string[]
  format?: Format
  failOn?: FailOn
}

class UsageError extends Error {}

export async function runCli(argv: string[], io: CliIo = {}): Promise<number> {
  let stdout = io.stdout ?? ((chunk: string) => process.stdout.write(chunk))
  let stderr = io.stderr ?? ((chunk: string) => process.stderr.write(chunk))
  let cwd = io.cwd ?? process.cwd()

  try {
    let args = parseArgs(argv)

    if (args.help || args.command === undefined) {
      stdout(HELP)
      return 0
    }

    if (args.command !== 'check') {
      throw new UsageError(`Unknown command: ${args.command}`)
    }

    let config = await readConfig(cwd)
    let css = args.css ?? config.css
    let content = args.content.length > 0 ? args.content : (config.content ?? [])
    let format = args.format ?? config.format ?? 'text'
    let failOn = args.failOn ?? config.failOn ?? 'error'

    if (!css) throw new UsageError('Missing --css <file>.')
    if (content.length === 0) throw new UsageError('Missing --content <glob>.')

    let cssPath = path.resolve(cwd, css)
    let designSystem = await loadDesignSystem(cssPath)
    let files = await resolveContentFiles(content, cwd)

    let groups = []
    for (let file of files) {
      let source = await fs.readFile(file, 'utf8')
      if (source.includes('\0')) continue
      groups.push(...scanSource(source, designSystem, displayPath(cwd, file)))
    }

    let findings = analyzeGroups(designSystem, groups)
    stdout(format === 'json' ? formatJson(findings) : formatText(findings))

    return exitCode(findings, failOn)
  } catch (error) {
    stderr(`tailwind-doctor: ${errorMessage(error)}\n`)
    if (error instanceof UsageError) stderr('Run tailwind-doctor --help for usage.\n')
    return 2
  }
}

function parseArgs(argv: string[]): ParsedArgs {
  if (argv.includes('--help') || argv.includes('-h')) {
    return { help: true, content: [] }
  }

  let result: ParsedArgs = { content: [], help: false }
  let index = 0

  if (argv[0] !== undefined && !argv[0].startsWith('-')) {
    result.command = argv[0]
    index = 1
  }

  for (; index < argv.length; index++) {
    let argument = argv[index]
    let equals = argument.indexOf('=')
    let name = equals === -1 ? argument : argument.slice(0, equals)
    let inlineValue = equals === -1 ? undefined : argument.slice(equals + 1)

    switch (name) {
      case '--css':
        result.css = readValue(argv, ++index, inlineValue, '--css')
        if (inlineValue !== undefined) index--
        break
      case '--content':
        result.content.push(readValue(argv, ++index, inlineValue, '--content'))
        if (inlineValue !== undefined) index--
        break
      case '--format': {
        let value = readValue(argv, ++index, inlineValue, '--format')
        if (inlineValue !== undefined) index--
        if (value !== 'text' && value !== 'json') {
          throw new UsageError('--format must be "text" or "json".')
        }
        result.format = value
        break
      }
      case '--fail-on': {
        let value = readValue(argv, ++index, inlineValue, '--fail-on')
        if (inlineValue !== undefined) index--
        if (value !== 'error' && value !== 'warn' && value !== 'none') {
          throw new UsageError('--fail-on must be "error", "warn", or "none".')
        }
        result.failOn = value
        break
      }
      default:
        throw new UsageError(`Unknown option: ${argument}`)
    }
  }

  return result
}

function readValue(
  argv: string[],
  index: number,
  inlineValue: string | undefined,
  flag: string,
): string {
  if (inlineValue !== undefined) {
    if (inlineValue.length === 0) throw new UsageError(`${flag} requires a value.`)
    return inlineValue
  }

  let value = argv[index]
  if (value === undefined || value.startsWith('-')) {
    throw new UsageError(`${flag} requires a value.`)
  }
  return value
}

async function resolveContentFiles(patterns: string[], cwd: string): Promise<string[]> {
  let files = new Set<string>()

  for (let pattern of patterns) {
    for await (let entry of glob(pattern, { cwd })) {
      let absolute = path.resolve(cwd, entry)
      let stat = await fs.stat(absolute).catch(() => null)
      if (!stat?.isFile()) continue
      if (isIgnored(cwd, absolute)) continue
      files.add(absolute)
    }
  }

  if (files.size === 0) {
    throw new UsageError(`No files matched content glob: ${patterns.join(', ')}`)
  }

  return [...files].sort()
}

function isIgnored(cwd: string, file: string): boolean {
  let relative = path.relative(cwd, file)
  if (relative === '' || relative.startsWith('..')) return false

  return relative
    .split(path.sep)
    .some((segment) => segment === 'node_modules' || segment === '.git')
}

function displayPath(cwd: string, file: string): string {
  let relative = path.relative(cwd, file)
  let value =
    relative !== '' && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : file
  return value.split(path.sep).join('/')
}

function exitCode(findings: Finding[], failOn: FailOn): number {
  if (failOn === 'none') return 0

  let threshold = failOn === 'error' ? 2 : 1
  let rank = { error: 2, warn: 1, info: 0 }

  return findings.some((finding) => rank[finding.severity] >= threshold) ? 1 : 0
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const HELP = `tailwind-doctor check --css <file> --content <glob> [options]

Options:
  --css <file>       Tailwind CSS entry file
  --content <glob>   Files to scan (repeatable)
  --format <format>  Output format: text (default) or json
  --fail-on <level>  Exit 1 at this severity: error (default), warn, or none
  -h, --help         Show this help

Configuration:
  Optional doctor.config.json in the current directory with "css", "content",
  "format", and "failOn" fields. Command line flags win.
`
