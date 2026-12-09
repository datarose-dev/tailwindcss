import { describe, expect, test } from 'vitest'
import { compile } from './compile'

const css = `@obfuscate "*";
@theme { --spacing: 0.25rem; }
@layer utilities { @tailwind utilities; }`

function options(obfuscate: Parameters<typeof compile>[1]['obfuscate']) {
  return {
    base: process.cwd(),
    onDependency() {},
    obfuscate,
  }
}

describe('class obfuscation keys', () => {
  test('an explicit key is deterministic', async () => {
    let first = await compile(css, options({ key: 'test-key' }))
    let second = await compile(css, options({ key: 'test-key' }))

    first.build(['p-4'])
    second.build(['p-4'])

    expect(first.getObfuscateMapping().get('p-4')).toBe(
      second.getObfuscateMapping().get('p-4'),
    )
  })

  test('a random key produces different names', async () => {
    let first = await compile(css, options(true))
    let second = await compile(css, options(true))

    first.build(['p-4'])
    second.build(['p-4'])

    expect(first.getObfuscateMapping().get('p-4')).not.toBe(
      second.getObfuscateMapping().get('p-4'),
    )
  })

  test('obfuscation is disabled when requested', async () => {
    let compiler = await compile(css, options(false))
    let output = compiler.build(['p-4'])

    expect(output).toContain('.p-4')
    expect(compiler.getObfuscateMapping().size).toBe(0)
  })
})
