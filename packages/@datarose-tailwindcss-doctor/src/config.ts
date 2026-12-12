import fs from 'node:fs/promises'
import path from 'node:path'
import type { FailOn, Format } from './types'

export interface Config {
  css?: string
  content?: string[]
  format?: Format
  failOn?: FailOn
}

export const CONFIG_FILE = 'doctor.config.json'

export async function readConfig(cwd: string): Promise<Config> {
  let file = path.join(cwd, CONFIG_FILE)
  let source: string

  try {
    source = await fs.readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }

  let config: unknown
  try {
    config = JSON.parse(source)
  } catch (error) {
    throw new Error(`Could not parse ${CONFIG_FILE}: ${errorMessage(error)}`)
  }

  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new Error(`${CONFIG_FILE} must contain a JSON object.`)
  }

  let object = config as Record<string, unknown>
  let result: Config = {}

  if (object.css !== undefined) {
    if (typeof object.css !== 'string' || object.css.length === 0) {
      throw new Error(`${CONFIG_FILE}: "css" must be a non-empty string.`)
    }
    result.css = object.css
  }

  if (object.content !== undefined) {
    let content = object.content
    if (typeof content === 'string') content = [content]
    if (
      !Array.isArray(content) ||
      content.length === 0 ||
      content.some((value) => typeof value !== 'string' || value.length === 0)
    ) {
      throw new Error(`${CONFIG_FILE}: "content" must be a string or an array of strings.`)
    }
    result.content = content
  }

  if (object.format !== undefined) {
    if (object.format !== 'text' && object.format !== 'json') {
      throw new Error(`${CONFIG_FILE}: "format" must be "text" or "json".`)
    }
    result.format = object.format
  }

  let failOn = object.failOn ?? object['fail-on']
  if (failOn !== undefined) {
    if (failOn !== 'error' && failOn !== 'warn' && failOn !== 'none') {
      throw new Error(`${CONFIG_FILE}: "failOn" must be "error", "warn", or "none".`)
    }
    result.failOn = failOn
  }

  return result
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
