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

function config() {
  return {
    root: '/project',
    css: { devSourcemap: false },
    resolve: {},
    build: { ssr: false, cssMinify: false },
    createResolver: () => async () => undefined,
  }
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
    getObfuscateMapping: () => new Map(),
  })
})

async function generate(plugin: ReturnType<typeof tailwindcss>) {
  let configResolved = plugin[0].configResolved
  let resolved = typeof configResolved === 'function' ? configResolved : configResolved?.handler
  await resolved?.call({} as any, config() as any)
  let serve = plugin.find((entry) => entry.name === '@tailwindcss/vite:generate:serve')!
  let handler = (serve.transform as any).handler
  let warnings: string[] = []

  await handler.call(
    {
      addWatchFile: vi.fn(),
      warn: (message: string) => warnings.push(message),
    },
    '@import "tailwindcss";',
    '/project/src/app.css',
  )

  return warnings
}

test('reports doctor findings as Vite warnings', async () => {
  let warnings = await generate(tailwindcss())

  expect(mocks.createDoctorReporter).toHaveBeenCalledOnce()
  expect(mocks.createDoctorReporter.mock.calls[0][0].designSystem).toBe(designSystem)
  expect(warnings).toEqual([expect.stringContaining('src/a.html:1 warning property-conflict')])
})

test('doctor: false disables class conflict warnings', async () => {
  let warnings = await generate(tailwindcss({ doctor: false }))

  expect(mocks.createDoctorReporter).not.toHaveBeenCalled()
  expect(warnings).toEqual([])
})
