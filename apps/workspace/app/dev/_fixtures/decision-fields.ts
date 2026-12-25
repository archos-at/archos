import type {
  AnswerDecisionsRequest,
  CorrectDecisionRequest,
  DecideQuestionRequest,
  RecordDecisionRequest,
} from '@/lib/project-decisions/wire'

type Said<T, Unsaid extends keyof T> = { [K in Exclude<keyof T, Unsaid>]-?: string }

/**
 * Every field a change to the log stores, beside a word the person must read before they say yes.
 * `Required` and `Said` make a new field fail to compile here until it is given and worded.
 */
export const everyRecordedField = (ids: { document: string; attached: string; earlier: string }) => {
  const body: Required<Omit<RecordDecisionRequest, 'newDecisionId' | 'open' | 'decidedByUserId'>> = {
    statement: 'Fassade in Lärche',
    topic: 'Gebäudehülle',
    appliesTo: 'Haus A',
    decidedByName: 'Frau Lindner',
    decidedOn: '2026-10-12',
    basis: 'by_word',
    reason: 'Zu schwer für den Bestand',
    source: { label: 'Baustellenbegehung', quote: 'Machen wir doch Lärche.', documentId: ids.document },
    internal: true,
    teamStatement: 'Die Fassade ist entschieden',
    replaces: [{ decisionId: ids.earlier, onlyFor: 'Haus B' }],
    documentIds: [ids.attached],
  }
  const read: Said<typeof body, 'decidedOn' | 'basis' | 'source' | 'replaces' | 'documentIds' | 'internal'> = {
    statement: 'Fassade in Lärche',
    topic: 'Gebäudehülle',
    appliesTo: 'Haus A',
    decidedByName: 'Frau Lindner',
    reason: 'Zu schwer für den Bestand',
    teamStatement: 'Die Fassade ist entschieden',
  }
  return { body, read: [...Object.values(read), 'Baustellenbegehung', 'Machen wir doch Lärche.', 'Haus B'] }
}

export const everyDecidedField = (revision: number) => {
  const body: Required<Omit<DecideQuestionRequest, 'decidedByUserId'>> = {
    revision,
    statement: 'Fassade in Lärche',
    decidedByName: 'Frau Lindner',
    decidedOn: '2026-10-12',
    basis: 'in_writing',
    reason: 'Zu schwer für den Bestand',
  }
  return { body, read: [body.statement, 'Frau Lindner', 'Zu schwer für den Bestand'] }
}

/** Everything a correction can take away, taken away at once. */
export const everyClearedField = (revision: number): Required<Omit<CorrectDecisionRequest, 'statement'>> => ({
  revision,
  topic: null,
  appliesTo: null,
  reason: null,
  decidedOn: null,
  basis: null,
  teamStatement: null,
})

export const yesTo = (decisionId: string, revision: number): AnswerDecisionsRequest => ({ answers: [{ decisionId, revision, answer: 'yes' }] })
