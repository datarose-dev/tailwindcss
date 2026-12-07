import { afterEach, expect, test } from 'vitest'
import { getObfuscateMapping, obfuscateClassName, rewriteClassAttributes } from './obfuscate'
import { run } from './test-utils/run'

const css = String.raw

const input = css`
  @theme {
    --spacing: 0.25rem;
  }

  @layer utilities {
    @tailwind utilities;
  }
`

afterEach(() => {
  delete process.env.TAILWINDCSS_OBFUSCATE_SEED
})

test('leaves class names alone without a seed', async () => {
  expect(await run(['p-4'], input)).toContain('.p-4')
})

test('renames utility selectors when a seed is set', async () => {
  process.env.TAILWINDCSS_OBFUSCATE_SEED = 'build-1'

  let output = await run(['p-4', 'hover:underline'], input)

  expect(output).not.toContain('.p-4')
  expect(output).not.toContain('.hover\\:underline')
  expect(output).toMatch(/\.x[a-z0-9]{8}/)
  expect(getObfuscateMapping('build-1').get('p-4')).toMatch(/^x[a-z0-9]{8}$/)
})

test('keeps one mapping per seed and changes it across seeds', () => {
  expect(obfuscateClassName('p-4', 'seed-a')).toBe(obfuscateClassName('p-4', 'seed-a'))
  expect(obfuscateClassName('p-4', 'seed-a')).not.toBe(obfuscateClassName('p-4', 'seed-b'))
})

test('does not confuse a class name with a longer one that starts the same', async () => {
  process.env.TAILWINDCSS_OBFUSCATE_SEED = 'boundary'

  let output = await run(['p-4', 'p-40'], input)
  let mapping = getObfuscateMapping('boundary')

  expect(mapping.get('p-4')).not.toBe(mapping.get('p-40'))
  expect(output).not.toContain('.p-4')
  expect(output).not.toContain('.p-40')
})

test('rewrites class attributes with a mapping', () => {
  let mapping = new Map([
    ['p-4', 'x1'],
    ['flex', 'x2'],
  ])

  expect(rewriteClassAttributes('<div class="p-4 flex gap-2">', mapping)).toBe(
    '<div class="x1 x2 gap-2">',
  )
  expect(rewriteClassAttributes('<div className="p-4">', mapping)).toBe('<div className="x1">')
  expect(rewriteClassAttributes('<div data-x="p-4">', mapping)).toBe('<div data-x="p-4">')
})
