import { expect, test } from 'vitest'
import { args } from '../../utils/args'
import { options as buildOptions } from '../build'
import { help } from './index'

test('build help does not advertise a doctor command and documents --no-doctor', () => {
  let output = help({
    render: false,
    usage: ['tailwindcss build [--input input.css] [--output output.css] [--watch] [options…]'],
    options: {
      ...buildOptions(),
      '--help': { type: 'boolean', description: 'Display usage information', alias: '-h' },
    },
  })

  expect(output).not.toContain('tailwindcss doctor')
  expect(output).toContain('--no-doctor')
})

test('the CLI accepts --no-doctor', () => {
  let flags = args(buildOptions(), ['--watch', '--no-doctor'])

  expect(flags['--watch']).toBe(true)
  expect(flags['--no-doctor']).toBe(true)
})
