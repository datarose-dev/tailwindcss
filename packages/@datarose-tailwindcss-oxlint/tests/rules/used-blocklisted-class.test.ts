import { resolve } from 'node:path'
import { usedBlocklistedClass } from '../../src/rules/used-blocklisted-class'
import { makeFixtureRunner } from '../utils/with-fixture'

const fixture = resolve(__dirname, '../fixtures/blocklisted.css')
const run = makeFixtureRunner(fixture)

run('used-blocklisted-class', usedBlocklistedClass, {
  valid: [
    { code: '<div className="p-2" />', filename: 'test.tsx' },
    { code: '<div className="block" />', filename: 'test.tsx' },
  ],
  invalid: [
    {
      code: '<div className="flex" />',
      filename: 'test.tsx',
      errors: [{ messageId: 'blocklisted', data: { className: 'flex' } }],
    },
    {
      code: '<div className="p-2 hover:flex" />',
      filename: 'test.tsx',
      errors: [{ messageId: 'blocklisted', data: { className: 'hover:flex' } }],
    },
  ],
})
