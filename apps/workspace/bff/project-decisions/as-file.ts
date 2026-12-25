import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import type { DecisionSourceView, DecisionStanding, DecisionView, LinkedDecision } from './wire'

/** What a reader may rely on, said first and in the same words everywhere the agent meets a decision. */
export const STANDING_IN_WORDS: Readonly<Record<DecisionStanding, string>> = {
  confirmed: 'holds',
  unconfirmed: 'not confirmed, does not hold yet',
  open: 'open question',
  replaced: 'replaced, no longer holds',
  not_decided: 'was not decided',
}

/** Whatever somebody wrote stays on its line and between its quotes, so no name or reason can pass for a line of the file. */
const quoted = (text: string): string => JSON.stringify(text.replace(/\s+/g, ' ').trim())
const onDay = (instant: string): string => calendarDayIn(OFFICE_TIME_ZONE, new Date(instant))
const block = (text: string): string =>
  text
    .split(/\r\n|[\n\r\u2028\u2029]/)
    .map((line) => `> ${line}`.trimEnd())
    .join('\n')

const linked = ({ number, statement, confirmed }: LinkedDecision): string =>
  number === null ? '- an internal decision, which only the people it names read' : `- No. ${number} ${quoted(statement ?? '')}${confirmed ? '' : ' (not confirmed)'}`

const DOCUMENT_STATE = {
  here: '',
  changed: ', changed since',
  'in-bin': ', in the bin',
  deleted: ', deleted',
  'no-access': '',
} as const

function source({ quote, label, documentName, documentId, kind, state, addedAt }: DecisionSourceView): string {
  const document =
    state === null
      ? ''
      : documentName === null
        ? 'a document this reader may not open'
        : `${kind ?? 'document'} ${quoted(documentName)}${documentId ? ` (id ${documentId})` : ''}, attached on ${onDay(addedAt)}${DOCUMENT_STATE[state]}`
  return `- ${[quote && `found in the sentence ${quoted(quote)}`, label && quoted(label), document].filter(Boolean).join('; ')}`
}

const section = (heading: string, lines: readonly string[]): string | null => (lines.length === 0 ? null : `## ${heading}\n${lines.join('\n')}`)

/**
 * A decision as the file it reads as: its record in the head, then the sentence, why, and what it rests on. It is written when
 * somebody reads it and stored nowhere, so it says what this reader may know at this moment.
 */
export function decisionAsFile(decision: DecisionView): string {
  const head = [
    `number: ${decision.number}`,
    `status: ${STANDING_IN_WORDS[decision.standing]}`,
    decision.folder !== null && `folder: ${quoted(decision.folder)}`,
    `applies_to: ${decision.appliesTo === null ? 'the whole project' : `${quoted(decision.appliesTo)}, where it goes before one for the whole project`}`,
    decision.decidedByName !== null && `decided_by: ${quoted(decision.decidedByName)}${decision.withoutProof ? ' (no document shows it)' : ''}`,
    decision.decidedOn !== null && `decided_on: ${decision.decidedOn}`,
    decision.confirmedAt !== null && `confirmed_by: ${quoted(decision.confirmedByName ?? 'somebody who left')} on ${onDay(decision.confirmedAt)}`,
    decision.askedName !== null && `waits_for: ${quoted(decision.askedName)}`,
    decision.internal && 'internal: only the people it names read it',
    `recorded_by: ${quoted(decision.createdByName ?? 'somebody who left')}${decision.byAgent ? ', worded by the agent' : ''} on ${onDay(decision.createdAt)}`,
    `id: ${decision.id}`,
  ].filter((line) => line !== false)
  return [
    `---\n${head.join('\n')}\n---`,
    `# ${decision.statement.replace(/\s+/g, ' ').trim()}`,
    decision.question !== null && decision.standing !== 'open' && section('The question it answers', [block(decision.question)]),
    decision.reason !== null && section('Why', [block(decision.reason)]),
    section('What it rests on', decision.sources.map(source)),
    section('Replaces', decision.replaces.map(linked)),
    section('Replaced by', decision.replacedBy.map(linked)),
    section(
      'Already holds beside it',
      decision.alongside.map(({ number, statement, appliesTo }) => `- No. ${number} ${quoted(statement)}${appliesTo === null ? '' : `, only for ${quoted(appliesTo)}`}`)
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
}
