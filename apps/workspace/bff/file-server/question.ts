import { z } from 'zod'
import { badQuestion } from './errors'
import { FILE_SERVER_LIMITS, toolInputSchemas } from './wire'

export const ALL_BELOW = 20
const MOST_CONTEXT = 3

type Given = Readonly<Record<string, unknown>>
type Browsing = 'list' | 'glob' | 'grep' | 'read'

const TREE = 'files-browse `tree` does not work on the office’s server. Use `list` with `depth`: it says how many files each folder holds and when it last changed.'
const REVISIONS = 'files-browse `revisions` does not work on the office’s server, which keeps no history. `list` or `glob` the folder: the names and dates tell the revisions.'
const INSTEAD: Readonly<Record<string, string>> = {
  tree: TREE,
  revisions: REVISIONS,
}

export function browsingOf(how: string): Browsing {
  if (how === 'list' || how === 'glob' || how === 'grep' || how === 'read') return how
  throw badQuestion(INSTEAD[how] ?? 'On the office’s server `how` is list, glob, grep or read.')
}

const TAKES = {
  list: ['depth', 'name_contains', 'changed_since', 'added_since', 'sort', 'offset', 'limit'],
  glob: ['pattern', 'sort', 'offset', 'limit'],
  grep: ['pattern', 'glob', 'mode', 'output_mode', 'context', 'max_count', 'offset', 'limit'],
  read: ['pages', 'max_characters'],
} as const satisfies Record<Browsing, readonly string[]>

/** What an input holds when nobody asked for it. */
const UNASKED: Readonly<Record<string, readonly unknown[]>> = {
  context: [0],
  offset: [0],
  mode: ['exact'],
  output_mode: ['files_with_matches'],
  stemmed: [false],
  shelf: ['project'],
}
const NAMES = new Set(['how', 'path', 'paths'])

const isAsked = ([key, value]: [string, unknown]): boolean => !NAMES.has(key) && value !== null && value !== undefined && value !== '' && !UNASKED[key]?.includes(value)

function pagesOf(pages: unknown): unknown {
  return typeof pages === 'number' ? String(pages) : pages
}

function translated(how: Browsing, asked: Given): Record<string, unknown> {
  const { added_since, pages, sort, context, ...rest } = asked
  const order = sort === 'folder' ? 'name' : sort
  const onlyFiles = how === 'list' && (rest.name_contains !== undefined || rest.changed_since !== undefined || added_since !== undefined || order === 'newest')
  return {
    ...(onlyFiles ? { depth: ALL_BELOW } : {}),
    ...(added_since === undefined ? {} : { changed_since: added_since }),
    ...rest,
    ...(order === undefined ? {} : { sort: order }),
    ...(context === undefined ? {} : { context: typeof context === 'number' ? Math.min(context, MOST_CONTEXT) : context }),
    ...(pages === undefined ? {} : { pages: pagesOf(pages) }),
  }
}

const whatIsWrong = ({ issues }: z.ZodError): string => issues.map(({ path, message }) => `${path.join('.') || 'input'}: ${message}`).join('; ')

/** The arguments of the server’s tool, as files-browse was asked. What the server cannot do is said, never dropped. */
export function toolArguments(how: Browsing, question: Given): Record<string, unknown> {
  const asked = Object.fromEntries(Object.entries(question).filter(isAsked))
  const takes: readonly string[] = TAKES[how]
  const unknown = Object.keys(asked).filter((key) => !takes.includes(key))
  if (unknown.length > 0) {
    throw badQuestion(`On the office’s server \`${how}\` does not take ${unknown.map((key) => `\`${key}\``).join(', ')}. It takes ${takes.map((key) => `\`${key}\``).join(', ')}. Ask again without it.`)
  }
  const args = translated(how, asked)
  const standIn = how === 'read' ? { folder: 'x', paths: ['x'] } : { folder: 'x' }
  const checked = toolInputSchemas[how].safeParse({ ...args, ...standIn })
  if (!checked.success) throw badQuestion(`This question cannot be asked of the office’s server: ${whatIsWrong(checked.error)}.`)
  return args
}

export function pathsAsked({ path, paths }: Given): string[] {
  const all = [path, ...(Array.isArray(paths) ? paths : [])].filter((one): one is string => typeof one === 'string' && one.trim() !== '')
  return [...new Set(all)]
}

export function requireFewPaths(paths: readonly string[]): void {
  if (paths.length === 0) throw badQuestion('`read` needs `path`, or `paths` for several files, each a path under /server/ as `list`, `glob` or `grep` wrote it.')
  if (paths.length > FILE_SERVER_LIMITS.readPaths) throw badQuestion(`\`read\` takes at most ${FILE_SERVER_LIMITS.readPaths} files at once.`)
}
