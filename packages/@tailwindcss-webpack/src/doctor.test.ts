import type { DesignSystem, Finding } from '@datarose/tailwindcss-doctor'
import { beforeEach, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  compile: vi.fn(),
  createDoctorReporter: vi.fn(),
}))

vi.mock('@tailwindcss/node', async (importOriginal) => {
  let actual = await importOriginal<typeof import('@tailwindcss/node')>()
  return { ...actual, compile: mocks.compile }
})

vi.mock('@datarose/tailwindcss-doctor', async (importOriginal) => {
  let actual = await importOriginal<typeof import('@datarose/tailwindcss-doctor')>()
  return { ...actual, createDoctorReporter: mocks.createDoctorReporter }
})

import { Features } from '@tailwindcss/node'
import tailwindLoader from './index'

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
  mocks.compile.mockReset()
  mocks.createDoctorReporter.mockReset()
  mocks.createDoctorReporter.mockImplementation((options) => ({
    setDesignSystem: vi.fn(),
    update: vi.fn(async () => options.onFinding(finding)),
  }))
  mocks.compile.mockResolvedValue({
    __unstable__designSystem: designSystem,
    sources: [],
    root: 'none',
    features: Features.AtApply,
    build: () => '',
  })
})

function run(options: { doctor?: boolean }, resource: string) {
  return new Promise<{ error: Error | null; warnings: Error[] }>((resolve) => {
    let warnings: Error[] = []

    tailwindLoader.call(
      {
        async: () => (error: Error | null) => resolve({ error, warnings }),
        getOptions: () => options,
        resourcePath: '/project/src/app.css',
        resource,
        mode: 'development',
        addDependency: vi.fn(),
        addContextDependency: vi.fn(),
        emitWarning: (warning: Error) => warnings.push(warning),
      } as any,
      '@import "tailwindcss";',
    )
  })
}

test('reports doctor findings as webpack warnings', async () => {
  let { error, warnings } = await run({}, '/project/src/doctor.css')

  expect(error).toBeNull()
  expect(mocks.createDoctorReporter).toHaveBeenCalledOnce()
  expect(mocks.createDoctorReporter.mock.calls[0][0].designSystem).toBe(designSystem)
  expect(warnings).toHaveLength(1)
  expect(warnings[0].message).toContain('src/a.html:1 warning property-conflict')
})

test('doctor: false disables class conflict warnings', async () => {
  let { error, warnings } = await run({ doctor: false }, '/project/src/doctor-off.css')

  expect(error).toBeNull()
  expect(mocks.createDoctorReporter).not.toHaveBeenCalled()
  expect(warnings).toEqual([])
})
