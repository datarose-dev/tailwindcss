import { describe, expect, test } from 'vitest'
import { compile } from './index'

const theme = `@theme { --spacing: 0.25rem; --color-red-500: #f00; }`

function input(css: string) {
  return `${css}\n${theme}\n@layer utilities { @tailwind utilities; }`
}

describe('class obfuscation', () => {
  test('is disabled by default', async () => {
    let compiler = await compile(input(''), {})
    let css = compiler.build(['p-4'])

    expect(css).toContain('.p-4')
    expect(compiler.getObfuscateMapping().size).toBe(0)
  })

  test('renames Tailwind utilities and custom classes with one mapping', async () => {
    let compiler = await compile(
      input('@obfuscate "*";\n@layer components { .btn { color: red; } }'),
      {
        obfuscate: {
          map: (name) => `o-${name}`,
        },
      },
    )

    let css = compiler.build(['p-4', 'hover:bg-red-500'])
    let mapping = compiler.getObfuscateMapping()

    expect(css).toContain('.o-p-4')
    expect(css).toContain('.o-btn')
    expect(css).toContain('.o-hover\\:bg-red-500')
    expect(css).not.toContain('.p-4')
    expect(mapping.get('p-4')).toBe('o-p-4')
    expect(mapping.get('btn')).toBe('o-btn')
  })

  test('exclusions always win', async () => {
    let compiler = await compile(
      input(
        '@obfuscate "*";\n@obfuscate not ".js-*";\n@layer components { .js-hook { color: red; } }',
      ),
      { obfuscate: { map: (name) => `o-${name}` } },
    )

    let css = compiler.build(['p-4'])

    expect(css).toContain('.o-p-4')
    expect(css).toContain('.js-hook')
    expect(css).not.toContain('.o-js-hook')
  })

  test('include patterns select classes', async () => {
    let compiler = await compile(input('@obfuscate ".bg-*";'), {
      obfuscate: { map: (name) => `o-${name}` },
    })

    let css = compiler.build(['p-4', 'bg-red-500'])

    expect(css).toContain('.p-4')
    expect(css).toContain('.o-bg-red-500')
  })

  test('is idempotent across repeated builds', async () => {
    let compiler = await compile(input('@obfuscate "*";'), {
      obfuscate: { map: (name) => `o-${name}` },
    })

    compiler.build(['p-4'])
    let css = compiler.build(['p-4', 'm-4'])

    expect(css).toContain('.o-p-4')
    expect(css).toContain('.o-m-4')
    expect(css).not.toContain('.o-o-p-4')
  })

  test('the config file can enable and exclude', async () => {
    let compiler = await compile(
      input('@config "./config.js";\n@layer components { .js-hook { color: red; } }'),
      {
        obfuscate: { map: (name) => `o-${name}` },
        async loadModule(id, base) {
          return {
            path: id,
            base,
            module: { obfuscate: { exclude: ['js-*'] } },
          }
        },
      },
    )

    let css = compiler.build(['p-4'])

    expect(css).toContain('.o-p-4')
    expect(css).toContain('.js-hook')
  })
})
