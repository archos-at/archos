import type { InboxToolAct, InboxToolThing, InboxToolVerb } from './types'

/** The words tool names are made of. A tool that deletes says so before anything else it does. */
const VERBS: Readonly<Record<InboxToolVerb, readonly string[]>> = {
  delete: ['delete', 'remove', 'trash', 'purge'],
  search: ['search', 'query', 'find'],
  read: ['get', 'read', 'fetch', 'list', 'retrieve', 'view', 'download'],
  send: ['send', 'post', 'reply', 'forward', 'publish'],
  create: ['create', 'add', 'new', 'insert', 'upload', 'schedule', 'append'],
  change: ['update', 'edit', 'set', 'move', 'rename', 'modify', 'patch', 'archive', 'assign'],
}

const THINGS: Readonly<Record<InboxToolThing, readonly string[]>> = {
  draft: ['draft'],
  message: ['message', 'mail', 'email'],
  event: ['event', 'meeting', 'appointment'],
  task: ['task', 'todo', 'reminder'],
  issue: ['issue', 'ticket'],
  card: ['card'],
  page: ['page'],
  document: ['document', 'doc'],
  file: ['file'],
  comment: ['comment'],
  row: ['row', 'record', 'item'],
  contact: ['contact'],
}

const wordsOf = (tool: string): string[] =>
  tool
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean)

const keysOf = <K extends string>(table: Readonly<Record<K, readonly string[]>>): K[] => Object.keys(table) as K[]

export function toolActOf(tool: string): InboxToolAct | null {
  const words = wordsOf(tool)
  const verbOf = (word: string): InboxToolVerb | undefined => keysOf(VERBS).find((verb) => VERBS[verb].includes(word))
  const verbs = words.flatMap((word) => verbOf(word) ?? [])
  const verb = verbs.includes('delete') ? 'delete' : verbs[0]
  if (!verb) return null
  const named = keysOf(THINGS).find((thing) => THINGS[thing].some((name) => words.includes(name) || words.includes(`${name}s`)))
  return { verb, thing: named ?? null }
}
