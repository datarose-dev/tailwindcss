#!/usr/bin/env node

import { args, type Arg } from './utils/args'

import * as build from './commands/build'
import * as canonicalize from './commands/canonicalize'
import { help } from './commands/help'
import { resolveRoute } from './utils/command'

const sharedOptions = {
  '--help': { type: 'boolean', description: 'Display usage information', alias: '-h' },
} satisfies Arg

function buildUsage(command = 'tailwindcss') {
  return `${command} [--input input.css] [--output output.css] [--watch] [--poll=ms] [options…]`
}

function rootHelp({ invalid }: { invalid?: string } = {}) {
  help({
    invalid,
    usage: [
      buildUsage('tailwindcss'),
      buildUsage('tailwindcss build'),
      canonicalize.usage(),
      'tailwindcss doctor [options…]',
    ],
    options: { ...build.options(), ...sharedOptions },
  })
}

async function run() {
  let argv = process.argv.slice(2)
  let command = argv[0]
  let rootFlags = args({ ...build.options(), ...sharedOptions }, argv)
  let route = resolveRoute(command)

  if (route === 'build') {
    let flags = args({ ...build.options(), ...sharedOptions }, argv.slice(1))

    if ((process.stdout.isTTY && argv.length === 1) || flags['--help']) {
      help({
        usage: [buildUsage('tailwindcss build')],
        options: { ...build.options(), ...sharedOptions },
      })
      process.exit(0)
    }

    await build.handle(flags)
    return
  }

  if (route === 'canonicalize') {
    let result = await canonicalize.runCommandLine({ argv: argv.slice(1) })

    if (result.stdout.length > 0) {
      process.stdout.write(`${result.stdout}\n`)
    }

    if (result.stderr.length > 0) {
      process.stderr.write(`${result.stderr}\n`)
    }

    process.exitCode = result.exitCode
    return
  }

  if (route === 'doctor') {
    let { runCli } = await import('@datarose/tailwindcss-doctor')
    process.exitCode = await runCli(argv.slice(1))
    return
  }

  if ((process.stdout.isTTY && command === undefined) || rootFlags['--help']) {
    rootHelp()
    process.exit(0)
  }

  if (command && route === 'invalid') {
    rootHelp({ invalid: command })
    process.exit(1)
  }

  let flags = args({
    ...build.options(),
    ...sharedOptions,
  })

  await build.handle(flags)
}

await run()
