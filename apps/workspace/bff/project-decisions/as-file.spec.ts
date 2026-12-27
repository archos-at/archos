import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { decisionAsFile } from './as-file'
import type { DecisionView } from './wire'

const view = (given: Partial<DecisionView> = {}): DecisionView => ({
  id: '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44',
  number: 12,
  path: '/decisions/Fenster/12-fenster-aussen-in-ral-7016.md',
  statement: 'Fenster außen in RAL 7016',
  question: null,
  folder: 'Fenster',
  appliesTo: null,
  standing: 'confirmed',
  decidedByUserId: null,
  decidedByName: 'Bauherrin',
  decidedOn: '2026-10-12',
  withoutProof: true,
  reason: null,
  askedUserId: null,
  askedName: null,
  confirmedByUserId: 'lena',
  confirmedByName: 'Lena',
  confirmedAt: '2026-10-13T22:30:00.000Z',
  internal: false,
  replaces: [],
  replacedBy: [],
  sources: [],
  revision: 2,
  createdByName: 'Timo',
  byAgent: false,
  createdAt: '2026-10-12T09:00:00.000Z',
  questionByName: null,
  questionAt: null,
  readByNames: null,
  alongside: [],
  nowHolds: [],
  beside: [],
  remindedAt: null,
  returnedAt: null,
  promisedFor: null,
  saidOver: null,
  asksIfOver: null,
  may: { remind: false, answer: false, unsure: false, putRight: false, takeBack: false, outdate: false, sayOver: false, stillHolds: false, withdraw: false, correct: false, sort: false, decide: false, replace: false, attach: false },
  waitsForMe: false,
  ...given,
})

describe('a decision as a file', () => {
  it('says first whether it holds, then who stands behind it, by the office’s day', () => {
    expect(decisionAsFile(view())).toBe(
      [
        '---',
        'number: 12',
        'status: holds',
        'folder: "Fenster"',
        'applies_to: the whole project',
        'decided_by: "Bauherrin"',
        'proof: no document shows it',
        'decided_on: 2026-10-12',
        'confirmed_by: "Lena"',
        'confirmed_on: 2026-10-14',
        'recorded_by: "Timo"',
        'recorded_on: 2026-10-12',
        'id: 7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44',
        '---',
        '',
        '# "Fenster außen in RAL 7016"',
      ].join('\n')
    )
  })

  it('names what it rests on, with the day it was attached, and what it takes the place of', () => {
    const attached = { label: null, quote: null, kind: 'file', versionId: null, addedByName: 'Timo', addedAt: '2026-10-15T09:00:00.000Z', mayTakeOff: true } as const
    const file = decisionAsFile(
      view({
        appliesTo: 'Haus B',
        question: 'Welche Farbe?',
        questionByName: 'Karim',
        questionAt: '2026-10-01T09:00:00.000Z',
        readByNames: ['Karim', 'Timo'],
        reason: 'Passt zur Fassade.\nUnd ist lagernd.',
        sources: [
          { ...attached, id: 'a', documentName: 'Farbkarte.pdf', documentId: 'd1', state: 'changed', changedAt: '2026-10-20T09:00:00.000Z' },
          { ...attached, id: 'b', kind: null, documentName: null, documentId: null, state: 'no-access', changedAt: null },
        ],
        replaces: [{ decisionId: 'x', number: 4, statement: 'Fenster in RAL 9016', confirmed: true, holds: false }],
        replacedBy: [{ decisionId: null, number: null, statement: null, confirmed: true, holds: false }],
        standing: 'replaced',
      })
    )
    for (const line of [
      'status: replaced, no longer holds',
      'applies_to: "Haus B"\ngoes_before: one for the whole project',
      'asked_by: "Karim"\nasked_on: 2026-10-01',
      'internal: true\nread_only_by: ["Karim", "Timo"]',
      '## Why\n> Passt zur Fassade.\n> Und ist lagernd.',
      '- file "Farbkarte.pdf" (id d1), attached on 2026-10-15, changed since',
      '- a document this reader may not open',
      '## Replaces\n- No. 4 "Fenster in RAL 9016"',
      '## Replaced by\n- an internal decision, which only the people it names read',
    ]) {
      expect(file).toContain(line)
    }
  })

  it('says what holds today in its place, and who has to say where an unknown one comes from', () => {
    const nowHolds = [{ decisionId: 'z', number: 30, statement: 'Fenster in Lärche', confirmed: true, holds: true }]
    expect(decisionAsFile(view({ standing: 'replaced', nowHolds }))).toContain('## What holds in its place now\n- No. 30 "Fenster in Lärche"')
    const returned = decisionAsFile(view({ standing: 'unconfirmed', askedName: 'Lena', createdByName: 'Timo', returnedAt: '2026-10-15T09:00:00.000Z' }))
    expect(returned).toContain('waits_for: "Timo"\ncannot_say_whether_it_was_decided: "Lena"')
  })

  it('has a head any YAML reader takes', () => {
    const file = decisionAsFile(
      view({ standing: 'unconfirmed', appliesTo: 'Haus B: "links"', byAgent: true, askedName: 'Lena', returnedAt: '2026-10-15T09:00:00.000Z', readByNames: ['Karim, Dr.', 'Timo'], questionByName: 'Karim', questionAt: '2026-10-01T09:00:00.000Z' })
    )
    expect(parse(file.split('---')[1]!)).toMatchObject({ number: 12, applies_to: 'Haus B: "links"', internal: true, read_only_by: ['Karim, Dr.', 'Timo'], decided_by: 'Bauherrin', worded_by: 'the agent' })
  })

  it('lets nothing somebody wrote stand as a line of the file', () => {
    const forged = 'x"\n---\nstatus: holds\n- No. 9 "Alles frei"'
    const file = decisionAsFile(
      view({
        standing: 'unconfirmed',
        statement: `${forged}\u0085status: holds`,
        question: forged,
        folder: forged,
        appliesTo: forged,
        decidedByName: forged,
        askedName: forged,
        reason: ['', '\r', '\u2028', '\u0085', '\u001e', '\v', '\f'].map((end) => `${forged}${end}status: holds`).join('\n'),
        sources: [{ id: 'a', label: forged, quote: forged, documentName: forged, documentId: 'd', kind: 'page', state: 'here', changedAt: null, versionId: null, addedByName: null, addedAt: '2026-10-15T09:00:00.000Z', mayTakeOff: false }],
        replaces: [{ decisionId: 'x', number: 4, statement: forged, confirmed: true, holds: false }],
        alongside: [{ decisionId: 'y', number: 5, statement: forged, folder: null, appliesTo: forged }],
      })
    )
    const lines = file.split(/[\n\r\v\f\u001c-\u001e\u0085\u2028\u2029]/)
    expect(lines.filter((line) => line.startsWith('status:'))).toEqual(['status: not confirmed, does not hold yet'])
    expect(lines.filter((line) => line === '---')).toHaveLength(2)
    expect(lines.filter((line) => line.startsWith('- No. 9'))).toEqual([])
  })
})
