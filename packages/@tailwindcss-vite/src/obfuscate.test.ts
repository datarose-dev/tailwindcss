import { expect, test } from 'vitest'
import { rewriteClassAttributes } from './obfuscate'

const mapping = new Map([
  ['p-4', 'x1'],
  ['flex', 'x2'],
])

test('rewrites static class attributes', () => {
  expect(rewriteClassAttributes('<div class="p-4 flex"></div>', mapping)).toBe(
    '<div class="x1 x2"></div>',
  )
})

test('rewrites className and class properties', () => {
  expect(rewriteClassAttributes('<div className="p-4"></div>', mapping)).toBe(
    '<div className="x1"></div>',
  )
  expect(rewriteClassAttributes('{ class: "flex p-4" }', mapping)).toBe('{ class: "x2 x1" }')
})

test('leaves dynamic expressions and unknown classes alone', () => {
  expect(rewriteClassAttributes('<div class={classes}></div>', mapping)).toBe(
    '<div class={classes}></div>',
  )
  expect(rewriteClassAttributes('<div class="other"></div>', mapping)).toBe(
    '<div class="other"></div>',
  )
})
