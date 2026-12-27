import { calendarDayIn, OFFICE_TIME_ZONE } from '@/lib/format'
import { linesOf, onOneLine } from './one-line'
import type { DecisionSourceView, DecisionStanding, DecisionView, LinkedDecision } from './wire'

export const STANDING_IN_WORDS: Readonly<Record<DecisionStanding, string>> = {
  confirmed: 'holds',
  unconfirmed: 'not confirmed, does not hold yet',
  open: 'open question',
  replaced: 'replaced, no longer holds',
  outdated: 'no longer holds',
  not_decided: 'was not decided',
}

/** Whatever somebody wrote stays on its line and between its quotes, so no name or reason can pass for a line of the file. */
const quoted = (text: string): string => JSON.stringify(onOneLine(text))
const onDay = (instant: string): string => calendarDayIn(OFFICE_TIME_ZONE, new Date(instant))
const block = (text: string): string =>
  linesOf(text)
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

export function decisionAsFile(decision: DecisionView): string {
  const head = [
    `number: ${decision.number}`,
    `status: ${STANDING_IN_WORDS[decision.standing]}`,
    decision.folder !== null && `folder: ${quoted(decision.folder)}`,
    `applies_to: ${decision.appliesTo === null ? 'the whole project' : quoted(decision.appliesTo)}`,
    decision.appliesTo !== null && 'goes_before: one for the whole project',
    decision.decidedByName !== null && `decided_by: ${quoted(decision.decidedByName)}`,
    decision.decidedByName !== null && decision.withoutProof && 'proof: no document shows it',
    decision.decidedOn !== null && `decided_on: ${decision.decidedOn}`,
    decision.confirmedAt !== null && `confirmed_by: ${quoted(decision.confirmedByName ?? 'somebody who left')}\nconfirmed_on: ${onDay(decision.confirmedAt)}`,
    decision.askedName !== null && `waits_for: ${quoted(decision.returnedAt === null ? decision.askedName : (decision.createdByName ?? 'somebody who left'))}`,
    decision.askedName !== null && decision.returnedAt !== null && `cannot_say_whether_it_was_decided: ${quoted(decision.askedName)}`,
    decision.saidOver !== null && `said_to_be_over_by: ${quoted(decision.saidOver.byName ?? 'somebody who left')}\nholds_until_answered_by: ${quoted(decision.saidOver.askedName ?? 'somebody who left')}`,
    decision.saidOver?.note != null && `said_to_be_over_because: ${quoted(decision.saidOver.note)}`,
    decision.readByNames !== null && `internal: true\nread_only_by: [${decision.readByNames.map(quoted).join(', ')}]`,
    decision.questionByName !== null && decision.questionAt !== null && decision.standing !== 'open' && `asked_by: ${quoted(decision.questionByName)}\nasked_on: ${onDay(decision.questionAt)}`,
    `recorded_by: ${quoted(decision.createdByName ?? 'somebody who left')}\nrecorded_on: ${onDay(decision.createdAt)}`,
    decision.byAgent && 'worded_by: the agent',
    `id: ${decision.id}`,
  ].filter((line) => line !== false)
  return [
    `---\n${head.join('\n')}\n---`,
    `# ${quoted(decision.statement)}`,
    decision.question !== null && decision.standing !== 'open' && section('The question it answers', [block(decision.question)]),
    decision.reason !== null && section('Why', [block(decision.reason)]),
    section('What it rests on', decision.sources.map(source)),
    section('Replaces', decision.replaces.map(linked)),
    section('Replaced by', decision.replacedBy.map(linked)),
    section('What holds in its place now', decision.nowHolds.map(linked)),
    section('Holds beside it, as a person said', decision.beside.map(linked)),
  ]
    .filter(Boolean)
    .join('\n\n')
}
