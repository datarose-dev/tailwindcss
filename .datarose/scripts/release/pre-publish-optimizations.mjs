import fs from 'node:fs/promises'
import path from 'node:path'
import postcss from 'postcss'
import atImport from 'postcss-import'
import prettier from 'prettier'

// Performance optimization: Inline the contents of the `tailwindcss/index.css`
// file so that we don't need to handle imports at runtime.
{
  const file = path.resolve(import.meta.dirname, '../../../packages/tailwindcss/index.css')
  let contents = await fs.readFile(file, 'utf-8')
  const result = await postcss().use(atImport()).process(contents, { from: file })
  const inlined = await prettier.format(result.css, { filepath: file })
  await fs.writeFile(file, inlined, 'utf-8')
}
