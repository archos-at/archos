import type {
  AnswerDecisionsRequest,
  CorrectDecisionRequest,
  DecideQuestionRequest,
  RecordDecisionRequest,
} from '@/lib/project-decisions/wire'

type Said<T, Unsaid extends keyof T> = { [K in Exclude<keyof T, Unsaid>]-?: string }

/** `Required` and `Said` make a new field of a decision fail to compile here until a person reads it before their yes. */
export const everyRecordedField = (ids: { document: string; attached: string; earlier: string; beside: string }) => {
  const body: Required<Omit<RecordDecisionRequest, 'newDecisionId' | 'open' | 'decidedByUserId'>> = {
    statement: 'Fassade in Lärche',
    folder: 'Gebäudehülle',
    appliesTo: 'Haus A',
    decidedByName: 'Frau Lindner',
    decidedOn: '2026-10-12',
    reason: 'Zu schwer für den Bestand',
    source: { label: 'Baustellenbegehung', quote: 'Machen wir doch Lärche.', documentId: ids.document },
    internal: true,
    replaces: [ids.earlier],
    beside: [ids.beside],
    documentIds: [ids.attached],
  }
  const read: Said<typeof body, 'decidedOn' | 'source' | 'replaces' | 'beside' | 'documentIds' | 'internal'> = {
    statement: 'Fassade in Lärche',
    folder: 'Gebäudehülle',
    appliesTo: 'Haus A',
    decidedByName: 'Frau Lindner',
    reason: 'Zu schwer für den Bestand',
  }
  return { body, read: [...Object.values(read), 'Baustellenbegehung', 'Machen wir doch Lärche.'] }
}

export const everyDecidedField = (revision: number) => {
  const body: Required<Omit<DecideQuestionRequest, 'decidedByUserId'>> = {
    revision,
    statement: 'Fassade in Lärche',
    decidedByName: 'Frau Lindner',
    decidedOn: '2026-10-12',
    reason: 'Zu schwer für den Bestand',
  }
  return { body, read: [body.statement, 'Frau Lindner', 'Zu schwer für den Bestand'] }
}

/** Everything a correction can take away, taken away at once. */
export const everyClearedField = (revision: number): Required<Omit<CorrectDecisionRequest, 'statement'>> => ({
  revision,
  folder: null,
  appliesTo: null,
  reason: null,
  decidedOn: null,
})

export const yesTo = (decisionId: string, revision: number): AnswerDecisionsRequest => ({ answers: [{ decisionId, revision, answer: 'yes' }] })
