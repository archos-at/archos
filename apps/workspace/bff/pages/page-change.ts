import { UnprocessableError } from '@/lib/api/errors'
import { withInsert } from './page-insert'
import { nearestLine, storedPageText, wholePageText, withEdit } from './page-text'
import { MAX_PAGE_CHARACTERS, type EditPageRequest } from './page-wire'

export interface AbsentQuote {
  readonly label: string
  readonly quote: string
}

export type ChangeRefusal =
  | { reason: 'not_found'; field: string; wanted: string; text: string }
  | { reason: 'found_more_than_once'; field: string; count: number }
  | { reason: 'unbalanced' | 'page_left_open' | 'masked'; field: string }
  | { reason: 'too_long'; characters: number }
  | { reason: 'nothing_changed' }
  | { reason: 'passage_id'; written: string }
  | { reason: 'quote_absent'; absent: readonly AbsentQuote[] }
  | { reason: 'unknown_source'; label: string; document: string }

export type ChangedText = { ok: true; text: string } | { ok: false; refusal: ChangeRefusal }

const refused = (refusal: ChangeRefusal): ChangedText => ({ ok: false, refusal })

const inUnixLines = (text: string): string => text.replaceAll('\r\n', '\n')

export function changedText(stored: string, { edits = [], insert = [], wholeText }: EditPageRequest): ChangedText {
  let text = inUnixLines(stored)
  for (const [index, { oldText, newText, replaceAll }] of edits.entries()) {
    const field = `edits[${index}].oldText`
    const edited = withEdit(text, { oldText: inUnixLines(oldText), newText: inUnixLines(newText), replaceAll })
    if (edited.ok) text = edited.text
    else return refused(edited.reason === 'not_found' ? { reason: edited.reason, field, wanted: inUnixLines(oldText), text } : { reason: edited.reason, field, count: edited.count })
  }
  for (const [index, asked] of insert.entries()) {
    const place = asked.before === undefined ? 'after' : 'before'
    const inserted = withInsert(text, { ...asked, markdown: inUnixLines(asked.markdown) })
    if (inserted.ok) {
      text = inserted.text
      continue
    }
    const field = `insert[${index}].${place}`
    if (inserted.reason === 'not_found') return refused({ reason: inserted.reason, field, wanted: inUnixLines(asked[place] ?? ''), text })
    if (inserted.reason === 'found_more_than_once') return refused({ reason: inserted.reason, field, count: inserted.count })
    return refused({ reason: inserted.reason, field: `insert[${index}].markdown` })
  }
  if (wholeText !== undefined) text = wholePageText(inUnixLines(wholeText))
  else if (text.length > MAX_PAGE_CHARACTERS) return refused({ reason: 'too_long', characters: text.length })

  const next = storedPageText(stored.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text)
  return next === stored ? refused({ reason: 'nothing_changed' }) : { ok: true, text: next }
}

export function changedBehindMask(stored: string, change: EditPageRequest): ChangedText {
  if (change.wholeText !== undefined) return refused({ reason: 'masked', field: 'wholeText' })
  const changed = changedText(stored, change)
  return changed.ok || !('field' in changed.refusal) ? changed : refused({ reason: 'masked', field: changed.refusal.field })
}

const LONGEST_LINE_SHOWN = 300

const shown = (line: string): string => (line.length > LONGEST_LINE_SHOWN ? `${line.slice(0, LONGEST_LINE_SHOWN)}…` : line)

const QUOTE_START = 80
const startOf = (quote: string): string => (quote.length > QUOTE_START ? `${quote.slice(0, QUOTE_START)}…` : quote)

const isEdit = (field: string): boolean => field.startsWith('edits')

export function refusalWords(refusal: ChangeRefusal): string {
  switch (refusal.reason) {
    case 'not_found': {
      const { field, wanted, text } = refusal
      const nearest = nearestLine(text, wanted)
      return (
        `\`${field}\` is not in the text as sent, so nothing was changed. ` +
        (nearest ? `The nearest line is: ${shown(nearest)}\nCopy it from there word for word${isEdit(field) ? '' : ', from its start'}.` : 'Read the page again and copy it word for word, line breaks included.')
      )
    }
    case 'found_more_than_once':
      return isEdit(refusal.field)
        ? `\`${refusal.field}\` is in the page ${refusal.count} times, so nothing was changed. Take in more of the text around it, or send \`replaceAll: true\` to change all ${refusal.count}.`
        : `${refusal.count} lines of the page start with \`${refusal.field}\`, so nothing was changed. Send more of the line, or a line near it that is there once.`
    case 'unbalanced':
      return `\`${refusal.field}\` opens a \`\`\` or ::: block without closing it, or closes one it did not open, so nothing was changed. Send the block from its first to its last line.`
    case 'page_left_open':
      return 'The last ``` or ::: block of the page has no closing line, so nothing can follow it, and nothing was changed. Close it with `edits` first.'
    case 'masked':
      return refusal.field === 'wholeText'
        ? 'Words of this page are masked for you and `wholeText` would lose them, so nothing was changed. Send `edits` or `insert` instead.'
        : `\`${refusal.field}\` meets words that are masked for you, so nothing was changed. Leave them out and name only what is around them.`
    case 'too_long':
      return `The page would be ${refusal.characters} characters long, over the ${MAX_PAGE_CHARACTERS} a page holds, so nothing was changed. Put the text in a page of its own and link it.`
    case 'nothing_changed':
      return 'The page says exactly this already, so nothing was changed.'
    case 'passage_id':
      return (
        `\`${refusal.written}\` names a passage only in this conversation; nobody can open it from a page, so nothing was changed. ` +
        'Write the source itself behind the sentence, `:cite[Title, clause, page]{document="…" page="…" clause="…" quote="…"}`, with the document, page and words that passage was printed with. ' +
        'The office’s own agent may keep its passage ids if it calls the operation directly instead of from a script. If it is no source, put it in backticks.'
      )
    case 'quote_absent':
      return (
        `Quotes that do not stand in their document, so nothing was changed: ${refusal.absent.map(({ label, quote }) => `\`${shown(label)}\` "${startOf(quote)}"`).join(', ')}. ` +
        'Send the words exactly as the document prints them, with "[...]" for what was left out, or leave `quote` out.'
      )
    case 'unknown_source':
      return (
        `\`${shown(refusal.label)}\` cites "${shown(refusal.document)}", which is neither a document id nor a file of the base knowledge, so nothing was changed. ` +
        'Take the document id from the passage or a listing, or for a law its address as `url`.'
      )
  }
}

export function changeRefused(refusal: ChangeRefusal): UnprocessableError {
  const { reason, field, count } = { field: undefined, count: undefined, ...refusal }
  return new UnprocessableError(refusalWords(refusal), {
    reason,
    ...(field === undefined ? {} : { field }),
    ...(count === undefined ? {} : { count }),
    ...(refusal.reason === 'quote_absent' && { quotes: refusal.absent.map(({ quote }) => quote) }),
  })
}
