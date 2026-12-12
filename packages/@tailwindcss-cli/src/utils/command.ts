export type Route = 'build' | 'canonicalize' | 'doctor' | 'default' | 'invalid'

export function resolveRoute(command: string | undefined): Route {
  if (command === 'build' || command === 'canonicalize' || command === 'doctor') {
    return command
  }

  return command === undefined || command.startsWith('-') ? 'default' : 'invalid'
}
