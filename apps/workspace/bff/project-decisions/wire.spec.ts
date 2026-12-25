import { describe, expect, it } from 'vitest'
import { decisionPath } from './address'
import { decisionHref } from './href'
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
    ['outdated alone', { answer: 'outdated' }, true],
    ['outdated with what it replaces', { answer: 'outdated', replaces: [ID] }, false],
    ['outdated with what took its place', { answer: 'outdated', replacedBy: ID }, true],
    ['yes with what took its place', { answer: 'yes', replacedBy: ID }, false],
    ['outdated with a wording', { answer: 'outdated', statement: 'x' }, false],
    ['unsure alone', { answer: 'unsure' }, true],
    ['unsure with another decider', { answer: 'unsure', decidedByName: 'Bauherrin' }, false],
    ['yes with what it replaces', { answer: 'yes', replaces: [ID] }, true],
    ['no with what it replaces', { answer: 'no', replaces: [ID] }, false],
    ['somebody else with what it replaces', { answer: 'someone_else', decidedByName: 'Bauherrin', replaces: [ID] }, true],
    ['somebody else without saying who', { answer: 'someone_else' }, false],
    ['somebody else by name', { answer: 'someone_else', decidedByName: 'Bauherrin' }, true],
  ])('%s', (_what, given, taken) => expect(answers(given)).toBe(taken))
})

describe('what a new decision may carry', () => {
  it.each([
    ['one decider twice', { decidedByUserId: 'me', decidedByName: 'Bauherrin' }, false],
    ['a source that says nothing', { source: {} }, false],
    ['a day that does not exist', { decidedOn: '2026-02-30' }, false],
    ['a decision by the client', { decidedByName: 'Bauherrin', decidedOn: '2026-12-01' }, true],
  ])('%s', (_what, given, taken) => expect(records(given)).toBe(taken))

  it('names each earlier decision once', () => {
    expect(setReplacedSchema.safeParse({ revision: 1, replaces: [ID, ID.toUpperCase()] }).success).toBe(false)
    expect(setReplacedSchema.parse({ revision: 1, replaces: [ID.toUpperCase()] }).replaces).toEqual([ID.toLowerCase()])
  })

  it.each(['Haus B/Dach', 'Dach\\Attika', '..', '%2e%2e', '12', 'Dach\nNo. 9 | holds', 'a:b*?', '[ab]', 'Dach\u202e', 'x'.repeat(61)])('takes no folder whose name could not stand in an address: %j', (folder) =>
    expect(records({ folder })).toBe(false)
  )
  it.each(['Dach & Fassade', '2. OG', 'Fenster (außen)'])('takes the folder %s', (folder) => expect(records({ folder })).toBe(true))
})

describe('where a decision is found', () => {
  it.each([
    [{ folder: 'Fenster', number: 12, statement: 'Fenster außen in RAL 7016' }, '/decisions/Fenster/12-fenster-aussen-in-ral-7016.md', '/app/projects/p1/files/decisions/Fenster/12'],
    [{ folder: null, number: 3, statement: 'Flachdach' }, '/decisions/3-flachdach.md', '/app/projects/p1/files/decisions/3'],
    [{ folder: 'Dach & Fassade', number: 4, statement: '…' }, '/decisions/Dach & Fassade/4.md', '/app/projects/p1/files/decisions/Dach%20%26%20Fassade/4'],
  ])('%j', (decision, path, href) => expect([decisionPath(decision), decisionHref('p1', decision)]).toEqual([path, href]))
})
