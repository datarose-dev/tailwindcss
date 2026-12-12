// Given a version, figure out what the release channel is so that we can publish to the correct
// channel on npm.
//
// E.g.:
//
//   1.2.3                  -> latest (default)
//   0.0.0-insiders.ffaa88  -> insiders
//   4.1.0-alpha.4          -> alpha

let version =
  process.argv[2] ||
  process.env.npm_package_version ||
  require('../../../packages/tailwindcss/package.json').version

const channel = /^\d+\.\d+\.\d+-([0-9A-Za-z-]+)/.exec(version)?.[1]
console.log(channel === 'datarose' ? 'next' : (channel ?? 'latest'))
