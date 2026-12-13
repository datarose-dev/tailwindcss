import type { DesignSystem, Finding } from '@datarose/tailwindcss-doctor'
import postcss from 'postcss'
import { beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  compileAst: vi.fn(),
  createDoctorReporter: vi.fn(),
}))

vi.mock('@tailwindcss/node', async (importOriginal) => {
  let actual = await importOriginal<typeof import('@tailwindcss/node')>()
  return { ...actual, compileAst: mocks.compileAst }
})

vi.mock('@datarose/tailwindcss-doctor', async (importOriginal) => {
  let actual = await importOriginal<typeof import('@datarose/tailwindcss-doctor')>()
  return { ...actual, createDoctorReporter: mocks.createDoctorReporter }
})

import { Features } from '@tailwindcss/node'
import tailwindcss from './index'

const designSystem = {} as DesignSystem

const finding: Finding = {
  rule: 'property-conflict',
  severity: 'warning',
  file: 'src/a.html',
  line: 1,
  group: 'p-2 p-4',
  classes: ['p-2', 'p-4'],
  variant: '',
  property: 'padding',
  message: '`p-2` and `p-4` set `padding` to different values.',
}

beforeEach(() => {
  mocks.compileAst.mockReset()
  mocks.createDoctorReporter.mockReset()
  mocks.createDoctorReporter.mockImplementation((options) => ({
    setDesignSystem: vi.fn(),
    update: vi.fn(async () => options.onFinding(finding)),
  }))
  mocks.compileAst.mockResolvedValue({
    __unstable__designSystem: designSystem,
    sources: [],
    root: 'none',
    features: Features.AtApply,
    build: () => [],
  })
})

async function run(options: { doctor?: boolean }, from: string) {
  let result = await postcss([tailwindcss(options)]).process('@import "tailwindcss";', { from })
  return result.warnings().map((warning) => warning.text)
}

test('reports doctor findings as PostCSS warnings', async () => {
  let warnings = await run({}, '/project/src/doctor.css')

  expect(mocks.createDoctorReporter).toHaveBeenCalledOnce()
  expect(mocks.createDoctorReporter.mock.calls[0][0].designSystem).toBe(designSystem)
  expect(warnings).toEqual([expect.stringContaining('src/a.html:1 warning property-conflict')])
})

test('doctor: false disables class conflict warnings', async () => {
  let warnings = await run({ doctor: false }, '/project/src/doctor-off.css')

  expect(mocks.createDoctorReporter).not.toHaveBeenCalled()
  expect(warnings).toEqual([])
})
