/**
 * @vitest-environment node
 *
 * Who a decision is put to, who may answer it and what each reader is shown,
 * with the real queries. `task db:test:rls` runs it.
 */
import { randomUUID } from 'node:crypto'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const ROLES: Record<string, string> = { lena: 'project-admin', timo: 'project-editor', nora: 'project-editor', vera: 'project-viewer' }
const FEES = randomUUID()
const state = vi.hoisted(() => ({ closed: false, readsFees: new Set<string>(), restrictedDocument: false }))

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('./notices', () => ({ onConfirmationAsked: vi.fn(), onDecisionAnswered: vi.fn(), settleAskedOf: vi.fn() }))
vi.mock('@/lib/authz/projects', async () => {
  const { ForbiddenError, NotFoundError } = await import('@/lib/api/errors')
  return {
    requireProjectAccess: vi.fn(async ({ userId }: { userId: string }, _projectId: string, needed: string | readonly string[]) => {
      const role = ROLES[userId]
      if (!role) throw new NotFoundError()
      if (needed !== 'project:view' && (state.closed || role === 'project-viewer')) throw new ForbiddenError()
      return { role, closed: state.closed, readsBecauseClosed: false }
    }),
  }
})
vi.mock('@/lib/authz/project-membership', () => ({
  PERMISSION_CHECKS_AT_ONCE: 4,
  userHoldsProjectPermission: vi.fn(async (_scope: unknown, _projectId: string, userId: string, permission: string) =>
    permission === 'project:manage' ? ROLES[userId] === 'project-admin' : userId in ROLES
  ),
}))
vi.mock('@/lib/authz/folder-access', () => ({
  clearanceOf: vi.fn(async ({ userId }: { userId: string }) => userId),
  readableFolderIdsFor: vi.fn(async (_organizationId: string, _projectId: string, userId: string) => (state.readsFees.has(userId) ? [FEES] : [])),
  getRestrictedFolderIds: vi.fn(async () => [FEES]),
}))
vi.mock('@/lib/documents/access', async () => {
  const { NotFoundError } = await import('@/lib/api/errors')
  return {
    getAccessibleDocument: vi.fn(async ({ userId }: { userId: string }, id: string) => {
      if (state.restrictedDocument && !state.readsFees.has(userId)) throw new NotFoundError()
      return { id, projectId: context.projectId, folderId: state.restrictedDocument ? FEES : null, filename: 'Angebot Statik.pdf', displayName: null }
    }),
  }
})
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(
    async () => new Map(['lena', 'timo', 'nora', 'vera'].map((id) => [id, { userId: id, name: id[0].toUpperCase() + id.slice(1), email: '', profilePictureUrl: null }]))
  ),
}))

import { runAsActingSession, type ActingOrigin } from '@/lib/agent-api/acting-session'
import type { AuthorizedSession } from '@/lib/auth/types'
import { onConfirmationAsked, onDecisionAnswered } from './notices'
import { answerDecisions, correctDecision, decideQuestion, listDecisions, readDecision, recordDecision, setReplaced } from './service'
import type { DecisionAnswerRequest, DecisionView, RecordDecisionRequest } from './wire'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_decision_service_${Date.now()}`
const context = { projectId: '', documentId: '' }
const sessionOf = (userId: string) => ({ userId, organizationId: ORG }) as AuthorizedSession
const record = async (userId: string, input: RecordDecisionRequest) => (await recordDecision(sessionOf(userId), context.projectId, input)).decision
const answer = (userId: string, decision: DecisionView, given: Omit<DecisionAnswerRequest, 'decisionId' | 'revision'>) =>
  answerDecisions(sessionOf(userId), context.projectId, { answers: [{ decisionId: decision.id, revision: decision.revision, ...given }] })
const seenBy = async (userId: string, id: string) => (await readDecision(sessionOf(userId), context.projectId, id)).decision
const asAgentOf = <T>(userId: string, run: () => Promise<T>, origin: ActingOrigin = {}) => runAsActingSession(sessionOf(userId), run, 'agent', origin)
const refusedWith = (reason: string) => ({ details: expect.objectContaining({ reason }) })

describe.skipIf(!url)('the decision log as each person meets it', () => {
  beforeAll(async () => {
    vi.stubEnv('APP_DATABASE_URL', url)
    const [{ getDb }, { withTenant }] = await Promise.all([import('@/lib/db'), import('@/lib/db/tenant-context')])
    const inOrg = <T>(run: () => PromiseLike<T>) => withTenant({ organizationId: ORG, userId: 'lena' }, run)
    const [project] = [
      ...(await inOrg(() =>
        getDb().execute<{ id: string }>(sql`insert into projects (organization_id, name, created_by, collection_name)
          values (${ORG}, 'Lindengasse', 'lena', ${`proj_${ORG}`}) returning id`)
      )),
    ]
    context.projectId = String(project.id)
    const [document] = [
      ...(await inOrg(() =>
        getDb().execute<{ id: string }>(sql`insert into documents (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome)
          values (${ORG}, ${context.projectId}::uuid, 'project', 'Angebot Statik.pdf', ${randomUUID()}, ${`proj_${ORG}`}, 'lena', 'completed', 'clean') returning id`)
      )),
    ]
    context.documentId = String(document.id)
  })
  afterAll(async () => {
    const [{ getDb }, { withTenant }] = await Promise.all([import('@/lib/db'), import('@/lib/db/tenant-context')])
    await withTenant({ organizationId: ORG, userId: 'lena' }, () => getDb().execute(sql`delete from projects where organization_id = ${ORG}`))
    vi.unstubAllEnvs()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    state.closed = false
    state.restrictedDocument = false
    state.readsFees.clear()
  })

  describe('who is asked', () => {
    it.each([
      ['the person recording, for their own', 'timo', { decidedByUserId: 'me' }, 'confirmed', null],
      ['the colleague who decided', 'timo', { decidedByUserId: 'nora' }, 'unconfirmed', 'nora'],
      ['the project lead, for the client', 'timo', { decidedByName: 'Bauherrin' }, 'unconfirmed', 'lena'],
      ['the project lead, when nobody is named', 'timo', {}, 'unconfirmed', 'lena'],
      ['nobody else, when the lead records what the client said', 'lena', { decidedByName: 'Bauherrin' }, 'confirmed', null],
    ] as const)('is %s', async (_who, by, decider, standing, asked) => {
      const decision = await record(by, { statement: 'Fenster in Holz-Alu', ...decider })
      expect([decision.standing, decision.askedUserId]).toEqual([standing, asked])
      expect(vi.mocked(onConfirmationAsked)).toHaveBeenCalledTimes(asked ? 1 : 0)
    })

    it('refuses a colleague who does not open the project', async () => {
      await expect(record('timo', { statement: 'x', decidedByUserId: 'otto' })).rejects.toMatchObject(refusedWith('decider-cannot-answer'))
    })

    it('waits for the person’s yes on what was found rather than told', async () => {
      const decision = await record('lena', { statement: 'Dach begrünt', decidedByUserId: 'me', source: { quote: 'Wir begrünen das Dach.' } })
      expect([decision.standing, decision.waitsForMe]).toEqual(['unconfirmed', true])
    })

    it('puts an open question to nobody', async () => {
      const question = await record('timo', { statement: 'Klinker oder Putz?', open: true, decidedByUserId: 'nora' })
      expect(question).toMatchObject({ standing: 'open', question: 'Klinker oder Putz?', askedUserId: null, decidedByUserId: null })
    })
  })

  describe('the agent', () => {
    it('records, and never confirms: not on recording, not on an open question, not as an answer', async () => {
      const recorded = await asAgentOf('lena', () => record('lena', { statement: 'Sockel in Sichtbeton', decidedByUserId: 'me' }))
      expect(recorded).toMatchObject({ standing: 'unconfirmed', askedUserId: 'lena', byAgent: true })
      const question = await record('lena', { statement: 'Welcher Lift?', open: true })
      const decided = await asAgentOf('lena', () =>
        decideQuestion(sessionOf('lena'), context.projectId, question.id, { revision: 1, statement: 'Lift ohne Triebwerksraum', decidedByUserId: 'me' })
      )
      expect(decided.decision.standing).toBe('unconfirmed')
      await expect(asAgentOf('lena', () => answer('lena', recorded, { answer: 'yes' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      expect((await seenBy('lena', recorded.id)).standing).toBe('unconfirmed')
    })

    it('carries the person’s own yes, once they gave it', async () => {
      const waiting = await record('timo', { statement: 'Geländer verzinkt', decidedByUserId: 'nora' })
      await asAgentOf('nora', () => answer('nora', waiting, { answer: 'yes' }), { decisionSource: 'elicitation' })
      const { decision, history } = await readDecision(sessionOf('timo'), context.projectId, waiting.id)
      expect(decision).toMatchObject({ standing: 'confirmed', confirmedByName: 'Nora' })
      expect(history.at(-1)).toMatchObject({ act: 'confirmed', byName: 'Nora', byAgent: false })
    })
  })

  describe('an answer', () => {
    it('is taken from the person asked or the lead, and from nobody else', async () => {
      const [one, two] = await Promise.all(['Tor elektrisch', 'Zaun bleibt'].map((statement) => record('timo', { statement, decidedByUserId: 'nora' })))
      await expect(answer('timo', one, { answer: 'yes' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      expect((await seenBy('timo', one.id)).may.answer).toBe(false)
      await answer('nora', one, { answer: 'yes', statement: 'Tor elektrisch, mit Notöffnung' })
      await answer('lena', two, { answer: 'yes' })
      expect(await seenBy('timo', one.id)).toMatchObject({ standing: 'confirmed', statement: 'Tor elektrisch, mit Notöffnung', confirmedByName: 'Nora' })
      expect((await seenBy('timo', two.id)).confirmedByName).toBe('Lena')
      expect(vi.mocked(onDecisionAnswered)).toHaveBeenCalledTimes(2)
    })

    it('may come from somebody who only reads the project', async () => {
      const waiting = await record('timo', { statement: 'Parkett geölt', decidedByUserId: 'vera' })
      expect((await seenBy('vera', waiting.id)).may).toEqual({ answer: true, correct: false, sort: false, decide: false, replace: false })
      const { answered } = await answer('vera', waiting, { answer: 'yes' })
      expect(answered[0].decision?.standing).toBe('confirmed')
    })

    it('passes it on to who did decide', async () => {
      const waiting = await record('timo', { statement: 'Türen in Eiche', decidedByUserId: 'nora' })
      const { answered } = await answer('nora', waiting, { answer: 'someone_else', decidedByName: 'Bauherrin' })
      expect(answered[0].decision).toMatchObject({ standing: 'unconfirmed', askedUserId: 'lena', decidedByName: 'Bauherrin', decidedByUserId: null })
    })

    it('goes through although the person no longer reads an internal decision they passed on', async () => {
      const waiting = await record('timo', { statement: 'Abzug 3 %', decidedByUserId: 'nora', internal: true })
      expect((await answer('nora', waiting, { answer: 'someone_else', decidedByName: 'Bauherrin' })).answered).toEqual([
        { decisionId: waiting.id, decision: null, refused: null },
      ])
      expect((await seenBy('lena', waiting.id)).askedUserId).toBe('lena')
    })

    it('takes each of several on its own, and names why one was refused', async () => {
      const [fresh, stale] = await Promise.all(['Rinne in Zink', 'Rinne in Kupfer'].map((statement) => record('timo', { statement, decidedByUserId: 'nora' })))
      await correctDecision(sessionOf('timo'), context.projectId, stale.id, { revision: 1, statement: 'Rinne in Kupfer, blank' })
      const { answered } = await answerDecisions(sessionOf('nora'), context.projectId, {
        answers: [stale, fresh].map(({ id, revision }) => ({ decisionId: id, revision, answer: 'yes' as const })),
      })
      expect(answered.map((one) => [one.decisionId, one.refused, one.decision?.standing])).toEqual([
        [stale.id, 'decision-moved-on', undefined],
        [fresh.id, null, 'confirmed'],
      ])
    })

    it('is refused in a closed project, which offers none', async () => {
      const waiting = await record('timo', { statement: 'Carport entfällt', decidedByUserId: 'nora' })
      state.closed = true
      expect((await seenBy('nora', waiting.id)).may.answer).toBe(false)
      await expect(answer('nora', waiting, { answer: 'yes' })).rejects.toMatchObject({ status: 403 })
    })
  })

  describe('what is written', () => {
    it('is corrected by whoever stands behind it, and sorted by anybody who works on the project', async () => {
      const decision = await record('nora', { statement: 'Atika 90 cm', decidedByUserId: 'me' })
      const change = (userId: string, input: { statement?: string; topic?: string }, revision = 1) =>
        correctDecision(sessionOf(userId), context.projectId, decision.id, { revision, ...input })
      await expect(change('timo', { statement: 'Attika 90 cm' })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await expect(change('lena', { statement: 'Attika 90 cm' })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await change('timo', { topic: 'Dach' })
      expect((await change('nora', { statement: 'Attika 90 cm' }, 2)).decision).toMatchObject({ statement: 'Attika 90 cm', topic: 'Dach', standing: 'confirmed' })
      await expect(change('nora', { statement: 'Attika 80 cm' }, 2)).rejects.toMatchObject(refusedWith('decision-moved-on'))
    })

    it('lets a lead say what a colleague’s decision replaces, and keeps the question beside the answer', async () => {
      const earlier = await record('lena', { statement: 'Heizung: Pellets', decidedByUserId: 'me' })
      const question = await record('timo', { statement: 'Heizung noch einmal?', open: true })
      const { decision } = await decideQuestion(sessionOf('nora'), context.projectId, question.id, { revision: 1, statement: 'Heizung: Wärmepumpe', decidedByUserId: 'me' })
      expect(decision).toMatchObject({ standing: 'confirmed', question: 'Heizung noch einmal?', number: question.number })
      const replaces = { revision: decision.revision, replaces: [{ decisionId: earlier.id }] }
      expect([(await seenBy('timo', decision.id)).may.replace, (await seenBy('lena', decision.id)).may.replace]).toEqual([false, true])
      await expect(setReplaced(sessionOf('timo'), context.projectId, decision.id, replaces)).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await setReplaced(sessionOf('lena'), context.projectId, decision.id, replaces)
      expect(await seenBy('timo', earlier.id)).toMatchObject({ standing: 'replaced', replacedBy: [{ number: decision.number, confirmed: true }] })
    })

    it('is recorded once though sent twice', async () => {
      const input = { newDecisionId: randomUUID(), statement: 'Blitzschutz Klasse III', decidedByName: 'Elektroplaner' }
      const [first, second] = [await record('timo', input), await record('timo', input)]
      expect(second.id).toBe(first.id)
      expect(vi.mocked(onConfirmationAsked)).toHaveBeenCalledTimes(1)
    })
  })

  describe('an internal decision', () => {
    it('asks who reads it when its document is restricted, and keeps the document’s words to who opens it', async () => {
      state.restrictedDocument = true
      state.readsFees.add('lena')
      const source = { quote: 'Pauschale 48.000', documentId: context.documentId }
      await expect(record('lena', { statement: 'Statik: Büro Nord', source })).rejects.toMatchObject(refusedWith('say-who-reads-it'))
      const open = await record('lena', { statement: 'Statik: Büro Nord', source, internal: false })
      const sourcesFor = async (userId: string) => (await readDecision(sessionOf(userId), context.projectId, open.id)).sources
      expect(await sourcesFor('lena')).toEqual([{ label: null, quote: 'Pauschale 48.000', documentName: 'Angebot Statik.pdf', documentId: context.documentId }])
      expect(await sourcesFor('timo')).toEqual([{ label: null, quote: null, documentName: null, documentId: null }])
    })

    it('is a hint with whom to ask for everybody else', async () => {
      await record('lena', { statement: 'Preisgrenze 1,2 Mio.', decidedByUserId: 'me', topic: 'Kosten', internal: true })
      const forTimo = await listDecisions(sessionOf('timo'), context.projectId, { limit: 200 })
      expect(forTimo.hints).toContainEqual({ topic: 'Kosten', teamStatement: null, askName: 'Lena' })
      expect(JSON.stringify(forTimo)).not.toContain('Preisgrenze')
      expect([forTimo.mayRecord, forTimo.leads]).toEqual([true, false])
    })
  })
})
