import type { DecisionView } from '@/lib/project-decisions/view'

const idOf = (number: number): string => `00000000-0000-4000-8000-${String(number).padStart(12, '0')}`

const MAY_NOTHING: DecisionView['may'] = { remind: false, answer: false, unsure: false, putRight: false, takeBack: false, outdate: false, sayOver: false, stillHolds: false, withdraw: false, correct: false, sort: false, decide: false, replace: false, attach: false }

type Said = Partial<Omit<DecisionView, 'may'>> & { may?: Partial<DecisionView['may']> }

export function decisionFixture(number: number, statement: string, { may, ...said }: Said = {}): DecisionView {
  return {
    id: idOf(number),
    number,
    path: `/decisions/${number}.md`,
    statement,
    question: null,
    folder: null,
    appliesTo: null,
    standing: 'confirmed',
    decidedByUserId: 'user_anna',
    decidedByName: 'Anna',
    decidedOn: '2026-12-01',
    withoutProof: false,
    reason: null,
    askedUserId: null,
    askedName: null,
    confirmedByUserId: 'user_anna',
    confirmedByName: 'Anna',
    confirmedAt: '2026-12-01T10:00:00.000Z',
    internal: false,
    replaces: [],
    replacedBy: [],
    beside: [],
    saidOver: null,
    sources: [],
    alongside: [],
    nowHolds: [],
    beside: [],
    returnedAt: null,
    remindedAt: null,
    promisedFor: null,
    saidOver: null,
    revision: 1,
    createdByName: 'Ben',
    byAgent: false,
    createdAt: '2026-12-01T10:00:00.000Z',
    questionByName: null,
    questionAt: null,
    readByNames: null,
    waitsForMe: false,
    ...said,
    may: { ...MAY_NOTHING, ...may },
  }
}

export const waitingFixture = (number: number, statement: string, said: Said = {}): DecisionView =>
  decisionFixture(number, statement, {
    standing: 'unconfirmed',
    confirmedByUserId: null,
    confirmedByName: null,
    confirmedAt: null,
    askedUserId: 'user_anna',
    askedName: 'Anna',
    waitsForMe: true,
    ...said,
    may: { answer: true, correct: true, replace: true, ...said.may },
  })

export const linkTo = ({ id, number, statement }: DecisionView, confirmed = true): DecisionView['replaces'][number] => ({ decisionId: id, number, statement, confirmed, holds: confirmed })
