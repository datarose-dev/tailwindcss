import { expect, test } from 'vitest'
import { resolveRoute } from './command'

test('doctor is a known command', () => {
  expect(resolveRoute('doctor')).toBe('doctor')
})

test('unknown commands are invalid', () => {
  expect(resolveRoute('wat')).toBe('invalid')
})

test('build and canonicalize stay known', () => {
  expect(resolveRoute('build')).toBe('build')
  expect(resolveRoute('canonicalize')).toBe('canonicalize')
})

test('missing or flag-only commands use the default build path', () => {
  expect(resolveRoute(undefined)).toBe('default')
  expect(resolveRoute('--input')).toBe('default')
})
