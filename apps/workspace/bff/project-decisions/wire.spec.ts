import { describe, expect, it } from 'vitest'
import { answerDecisionsSchema, recordDecisionSchema, setReplacedSchema } from './wire'

const ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'
const answers = (given: Record<string, unknown>) => answerDecisionsSchema.safeParse({ answers: [{ decisionId: ID, revision: 1, ...given }] }).success
const records = (given: Record<string, unknown>) => recordDecisionSchema.safeParse({ statement: 'Fassade in Lärche', ...given }).success

describe('what an answer may carry', () => {
  it.each([
    ['yes with the wording as decided', { answer: 'yes', statement: 'In Lärche, unbehandelt' }, true],
    ['yes naming another decider, which would be lost', { answer: 'yes', decidedByName: 'Bauherrin' }, false],
    ['no with a wording', { answer: 'no', statement: 'x' }, false],
    ['no alone', { answer: 'no' }, true],
    ['somebody else without saying who', { answer: 'someone_else' }, false],
    ['somebody else by name', { answer: 'someone_else', decidedByName: 'Bauherrin', basis: 'in_writing' }, true],
  ])('%s', (_what, given, taken) => expect(answers(given)).toBe(taken))
})

describe('what a new decision may carry', () => {
  it.each([
    ['one decider twice', { decidedByUserId: 'me', decidedByName: 'Bauherrin' }, false],
    ['how it is known, for a colleague who can say so here', { decidedByUserId: 'nora', basis: 'by_word' }, false],
    ['a sentence for the team without being internal', { teamStatement: 'x' }, false],
    ['a source that says nothing', { source: {} }, false],
    ['a day that does not exist', { decidedOn: '2026-02-30' }, false],
    ['a decision by the client', { decidedByName: 'Bauherrin', basis: 'in_writing', decidedOn: '2026-12-01' }, true],
  ])('%s', (_what, given, taken) => expect(records(given)).toBe(taken))

  it('names each earlier decision once', () => {
    const replaces = [{ decisionId: ID, onlyFor: 'Haus A' }, { decisionId: ID.toUpperCase(), onlyFor: 'Haus B' }]
    expect(setReplacedSchema.safeParse({ revision: 1, replaces }).success).toBe(false)
  })
})
