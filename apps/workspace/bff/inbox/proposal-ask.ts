import { createHash } from 'node:crypto'
import type { KindPayload } from '@/lib/proposals/kinds'
import type { FileOperationItem, FileOperationPayload, OperationPayload } from '@/lib/proposals/types'
import { markdownInWords } from '@/lib/text/markdown-words'
import { singleLine, truncateGraphemes } from '@/lib/text/graphemes'
import { CONNECTOR_CALL_OPERATION } from '@/shared/cards/connector-call'
import type { InboxProposalAsk, InboxProposalTurn } from './types'

export interface NamedTarget {
  id: string
  type: string
  name: string | null
}

export type ProposedCall = KindPayload & { projectId: string | null }

const NAMES_SHOWN = 2
const NAME_LENGTH = 120
const WORDS_LENGTH = 160
const SEARCH_DEPTH = 2

/** The fields that name what a call makes or changes, and those that hold what somebody will read, the likeliest first. */
const NAME_FIELDS = ['name', 'title', 'newName', 'displayName', 'fileName', 'folderName', 'subject', 'label', 'designation', 'topic']
const WORD_FIELDS = ['text', 'body', 'content', 'message', 'question', 'query', 'answer', 'note', 'comment', 'prompt', 'description', 'reason']
const RECIPIENT_FIELDS = ['to', 'recipients', 'emails', 'email']

const ID = /^[a-z]*_?[0-9a-f]{8}(?:-?[0-9a-f]{4}){3}-?[0-9a-f]{12}$/i

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const readable = (value: unknown): string | null => {
  const text = typeof value === 'string' ? singleLine(value) : ''
  return text && !ID.test(text) ? text : null
}

/** The first of these fields that says something, on the outermost level that has one. */
function firstOf(fields: readonly string[], from: unknown): string | null {
  let level: unknown[] = [from]
  for (let depth = 0; depth <= SEARCH_DEPTH && level.length > 0; depth += 1) {
    const records = level.flatMap((value) => (Array.isArray(value) ? value : [value])).filter(isRecord)
    for (const field of fields) {
      for (const record of records) {
        const found = readable(record[field])
        if (found) return found
      }
    }
    level = records.flatMap((record) => Object.values(record))
  }
  return null
}

function recipientsIn(body: unknown): string[] {
  if (!isRecord(body)) return []
  const given = RECIPIENT_FIELDS.flatMap((field) => body[field] ?? [])
  return given.flatMap((one) => readable(isRecord(one) ? (one.name ?? one.email) : one) ?? [])
}

const listed = (names: readonly string[]): Pick<InboxProposalAsk, 'names' | 'more'> => ({
  names: names.slice(0, NAMES_SHOWN).map((name) => truncateGraphemes(singleLine(name), NAME_LENGTH, '…')),
  more: Math.max(0, names.length - NAMES_SHOWN),
})

const said = (words: string | null): string | null => (words ? truncateGraphemes(singleLine(markdownInWords(words)), WORDS_LENGTH, '…') : null)

const together = (names: readonly string[]): string | null => {
  const { names: shown, more } = listed([...new Set(names)])
  return shown.length === 0 ? null : more > 0 ? `${shown.join(', ')} +${more}` : shown.join(', ')
}

type Said = Pick<InboxProposalAsk, 'names' | 'more' | 'to' | 'words'>

const present = (values: readonly (string | null | undefined)[]): string[] => values.filter((value): value is string => Boolean(value?.trim()))

function fileAsk({ operation, operations }: FileOperationPayload): Said {
  const of = (field: keyof FileOperationItem): string[] => present(operations.map((item) => item[field]))
  switch (operation) {
    case 'move':
      return { ...listed(of('document')), to: together(of('target_folder')), words: null }
    case 'rename':
      return { ...listed(of('document')), to: together(of('new_display_name')), words: null }
    case 'create_folder':
      return { ...listed(of('folder_name')), to: together(of('parent_folder')), words: null }
    case 'assign':
      return { ...listed(of('document')), to: together(of('member')), words: null }
  }
}

function connectorAsk({ input, summary }: OperationPayload): Said & { service: string | null } {
  const at = summary.indexOf(': ')
  const [service, called] = at > 0 ? [summary.slice(0, at), summary.slice(at + 2)] : [null, summary]
  const tool = service && called.toLowerCase().startsWith(`${service.toLowerCase()} `) ? called.slice(service.length + 1) : called
  const sent = isRecord(input.body) ? input.body.arguments : null
  return { service, ...listed(present([tool])), to: null, words: said(firstOf([...NAME_FIELDS, ...WORD_FIELDS], sent)) }
}

/** What a call makes has no name anywhere yet, so its own name is the one to say, not where it comes from. */
const MAKES_SOMETHING = /-create$/

/** The folder a call puts other things into; null where the folder itself is what it changes. */
function destinationOf(body: unknown, things: readonly NamedTarget[]): NamedTarget | null {
  if (!isRecord(body) || things.length < 2) return null
  return things.find((thing) => thing.type === 'folder' && thing.id === body.folderId) ?? null
}

const PROJECT_TURNS: ReadonlySet<unknown> = new Set<InboxProposalTurn>(['active', 'paused', 'closed'])

function turnOf({ operation, input: { body } }: OperationPayload): InboxProposalTurn | null {
  if (!isRecord(body)) return null
  if (operation === 'project-status-set') return PROJECT_TURNS.has(body.status) ? (body.status as InboxProposalTurn) : null
  const onlySwitches = operation === 'task-update' && Object.keys(body).every((field) => field === 'enabled' || field === 'name')
  return onlySwitches && typeof body.enabled === 'boolean' ? (body.enabled ? 'on' : 'off') : null
}

/** The project where it is what the call changes; an id beside it stands for something in it that has no name here. */
function onlyProjects(params: OperationPayload['input']['params'], targets: readonly NamedTarget[]): string[] {
  const projects = targets.filter((target) => target.type === 'project')
  const other = Object.values(params ?? {}).some((id) => !projects.some((project) => project.id === id))
  return other ? [] : present(projects.map((project) => project.name))
}

function operationAsk({ operation, input }: OperationPayload, targets: readonly NamedTarget[]): Said {
  const people = targets.filter((target) => target.type === 'member')
  const about = targets.filter((target) => target.type !== 'member' && target.type !== 'project')
  const destination = destinationOf(input.body, about)
  const things = present(about.filter((target) => target !== destination).map((target) => target.name))
  const named = firstOf(NAME_FIELDS, input.body)
  const words = named ? null : said(firstOf(WORD_FIELDS, input.body))
  const recipients = [...present(people.map((person) => person.name)), ...recipientsIn(input.body)]
  if (things.length === 0 && !named && !words && recipients.length === 0) return { ...listed(onlyProjects(input.params, targets)), to: null, words: null }
  if (things.length === 0 || (named && MAKES_SOMETHING.test(operation))) return { ...listed(present([named])), to: together(recipients), words }
  return { ...listed(things), to: together(present([destination?.name, named, ...recipients])), words }
}

function saidBy(call: ProposedCall, targets: readonly NamedTarget[]): Said & { service?: string | null } {
  switch (call.kind) {
    case 'file_operation':
      return fileAsk(call.payload)
    case 'memory':
      return { ...listed([]), to: null, words: said(call.payload.content) }
    case 'project_profile':
      return { ...listed([call.payload.title]), to: null, words: null }
    case 'office_shelf_norm':
      return { ...listed(call.payload.documents.map((document) => document.designation ?? document.name)), to: null, words: null }
    case 'operation':
      return call.payload.operation === CONNECTOR_CALL_OPERATION ? connectorAsk(call.payload) : operationAsk(call.payload, targets)
  }
}

const sortedKeys = (_key: string, value: unknown): unknown =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value

/** The same for two proposals of one change, whichever chat asked and in whatever order its fields were stored. */
export function sameChangeKey(call: ProposedCall): string {
  const change = call.kind === 'operation' ? { operation: call.payload.operation, input: call.payload.input } : call.payload
  return createHash('sha256').update(JSON.stringify([call.projectId, call.kind, change], sortedKeys)).digest('base64url').slice(0, 22)
}

/** What exactly is asked, so a request can be told from the next one and weighed before it is opened. */
export function proposalAskOf(call: ProposedCall, targets: readonly NamedTarget[]): InboxProposalAsk {
  return {
    operation: call.kind === 'operation' ? call.payload.operation : null,
    service: null,
    ...saidBy(call, targets),
    turn: call.kind === 'operation' ? turnOf(call.payload) : null,
    sameAs: sameChangeKey(call),
  }
}
