import { obfuscateClassName } from 'tailwindcss'
import { afterEach, expect, test } from 'vitest'
import { obfuscate } from './obfuscate'

afterEach(() => {
  delete process.env.TAILWINDCSS_OBFUSCATE_SEED
})

function renderChunk(code: string) {
  let plugin = obfuscate()
  let hook = plugin.renderChunk as (this: unknown, code: string, chunk: unknown) => unknown
  return hook.call({}, code, {}) as { code: string } | null
}

function transformHtml(html: string) {
  let plugin = obfuscate()
  let hook = plugin.transformIndexHtml as { handler: (html: string) => string }
  return hook.handler(html)
}

test('leaves the markup alone without a seed', () => {
  expect(renderChunk('el.className = "p-4"')).toBe(null)
  expect(transformHtml('<div class="p-4"></div>')).toBe('<div class="p-4"></div>')
})

test('rewrites class attributes in chunks and html with the recorded mapping', () => {
  process.env.TAILWINDCSS_OBFUSCATE_SEED = 'vite-test'
  let name = obfuscateClassName('p-4')

  expect(renderChunk('el.className = "p-4 flex"')).toEqual({
    code: `el.className = "${name} flex"`,
    map: null,
  })
  expect(transformHtml('<div class="p-4"></div>')).toBe(`<div class="${name}"></div>`)
})

test('does not touch attributes other than class and className', () => {
  process.env.TAILWINDCSS_OBFUSCATE_SEED = 'vite-test'
  obfuscateClassName('p-4')

  expect(renderChunk('el.title = "p-4"')).toBe(null)
  expect(transformHtml('<div title="p-4"></div>')).toBe('<div title="p-4"></div>')
})
