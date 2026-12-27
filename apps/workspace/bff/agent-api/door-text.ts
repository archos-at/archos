export interface ValueRoute {
  readonly argument: RegExp
  readonly value: string
  readonly as: string
}

export interface ValueName {
  readonly operation: string
  readonly discriminator: string
  readonly value: string
  readonly positional: string
  readonly routes?: readonly ValueRoute[]
}

export interface ToolNames {
  readonly [pythonTool: string]: string | ValueName
}

const browsing = (value: string, positional: string, routes?: readonly ValueRoute[]): ValueName =>
  ({ operation: 'files-browse', discriminator: 'how', value, positional, ...(routes ? { routes } : {}) })

const LISTING_ROUTES: readonly ValueRoute[] = [
  { argument: /\bview\s*[=:]\s*["']?tree["']?/, value: 'tree', as: '' },
  { argument: /\brevisions_of(?=\s*[=:])/, value: 'revisions', as: 'path' },
  { argument: /\bfolder(?=\s*[=:])/, value: 'list', as: 'path' },
]

export const FILES_BROWSE_NAMES: ToolNames = {
  ls: browsing('list', 'path'),
  list_files: browsing('list', 'path', LISTING_ROUTES),
  glob: browsing('glob', 'pattern'),
  grep: browsing('grep', 'pattern'),
  read_file: browsing('read', 'path'),
}

const CALLED = /`?\b([a-z][a-z0-9]*(?:_[a-z0-9]+)*)\(([^()`]*)\)`?/g
const TICKED = /`([a-z][a-z0-9]*(?:_[a-z0-9]+)*)`/g
const BARE = /\b([a-z][a-z0-9]*(?:_[a-z0-9]+)+)\b/g
const NAMED_ARGUMENT = /^\s*[a-z_]+\s*[=:]/

function picked(name: ValueName, value = name.value): string {
  return `${name.discriminator}: "${value}"`
}

function routed(name: ValueName, args: string): { value: string; args: string } {
  let value = name.value
  let rest = args
  for (const route of name.routes ?? []) {
    if (!route.argument.test(rest)) continue
    if (route.value !== name.value) value = route.value
    rest = rest.replace(route.argument, route.as).replace(/,\s*,/g, ',').replace(/^\s*,\s*|\s*,\s*$/g, '')
  }
  return { value, args: rest }
}

function calledInput(name: string | ValueName, args: string): string {
  if (typeof name === 'string') return args
  const chosen = routed(name, args)
  const given = chosen.args && !NAMED_ARGUMENT.test(chosen.args) ? `${name.positional}: ${chosen.args}` : chosen.args
  return [picked(name, chosen.value), ...(given ? [given] : [])].join(', ')
}

function called(name: string | ValueName, args: string): string {
  const op = typeof name === 'string' ? name : name.operation
  const input = calledInput(name, args.trim())
  return input ? `\`${op}\` with input {${input}}` : `\`${op}\``
}

function ticked(name: string | ValueName): string {
  return typeof name === 'string' ? `\`${name}\`` : `\`${name.operation}\` (\`${picked(name)}\`)`
}

const QUOTED_LINE = /^>/

export function withOperationNames(text: string, names: ToolNames): string {
  return text
    .split('\n')
    .map((line) => (QUOTED_LINE.test(line) ? line : renamedLine(line, names)))
    .join('\n')
}

function renamedLine(text: string, names: ToolNames): string {
  const known = (tool: string): string | ValueName | undefined => (Object.hasOwn(names, tool) ? names[tool] : undefined)
  return text
    .replace(CALLED, (match, tool: string, args: string) => {
      const name = known(tool)
      return name ? called(name, args) : match
    })
    .replace(TICKED, (match, tool: string) => {
      const name = known(tool)
      return name ? ticked(name) : match
    })
    .replace(BARE, (match, tool: string) => {
      const name = known(tool)
      return name === undefined ? match : typeof name === 'string' ? name : ticked(name)
    })
}

export const DEFAULT_EXCERPTS = 6

export const MAX_EXCERPTS = 50

export function excerptsOf(value: unknown): number {
  const asked = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  if (typeof asked !== 'number' || !Number.isInteger(asked)) return DEFAULT_EXCERPTS
  return Math.min(Math.max(asked, 0), MAX_EXCERPTS)
}
