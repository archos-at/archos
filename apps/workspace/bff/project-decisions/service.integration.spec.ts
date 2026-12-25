/**
 * @vitest-environment node
 *
 * Who a decision is put to, who may answer it and what each reader is shown,
 * with the real queries. `task db:test:rls` runs it.
 */
import { randomUUID } from 'node:crypto'
import type { AuthorizedSession } from '@/lib/auth/types'
import { sql, type SQL } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const ROLES: Record<string, string> = { lena: 'project-admin', timo: 'project-editor', nora: 'project-editor', vera: 'project-viewer' }
const FEES = randomUUID()
const PLANS = randomUUID()
const state = vi.hoisted(() => ({ closed: false, readsFees: new Set<string>(), promises: new Map<string, Date>() }))

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
/** A page kept as it reads has its test beside the pages, bff/pages/pages.integration.spec.ts. */
vi.mock('@/lib/pages/settle', () => ({ keepAsItReads: vi.fn() }))
vi.mock('./notices', () => ({
  onConfirmationAsked: vi.fn(), onDecisionAnswered: vi.fn(), keepAskedOf: vi.fn(), onReminded: vi.fn(), onReturned: vi.fn(), onSaidOver: vi.fn(),
  promisesIn: vi.fn(async () => state.promises), promisesAcross: vi.fn(async () => new Map()),
}))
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
/** The real tree and rule; only who was given the fees folder is said here. */
vi.mock('@/lib/authz/folder-access', async () => {
  const { computeFolderAccess } = await import('@/lib/authz/folder-access-rule')
  const { listProjectFolderTree } = await import('@/lib/authz/folder-access-repository')
  const accessOf = async (organizationId: string, projectId: string, userId?: string) =>
    computeFolderAccess(await listProjectFolderTree(organizationId, projectId), { levels: userId && state.readsFees.has(userId) ? { [FEES]: 'read' } : {}, seesEverything: false }, '')
  return {
    clearanceOf: vi.fn(async ({ userId }: { userId: string }) => userId),
    readableFolderIdsFor: vi.fn(async (_organizationId: string, _projectId: string, userId: string) => (state.readsFees.has(userId) ? [FEES] : [])),
    getProjectFolderAccess: vi.fn(({ organizationId, userId }: AuthorizedSession, projectId: string) => accessOf(organizationId, projectId, userId)),
    isFolderVisibleTo: vi.fn(async ({ organizationId, userId }: AuthorizedSession, projectId: string, folderId: string | null) => (await accessOf(organizationId, projectId, userId)).isVisible(folderId)),
    isFolderOpenToProject: vi.fn(async (organizationId: string, projectId: string, folderId: string | null) => (await accessOf(organizationId, projectId)).levelOf(folderId) !== 'none'),
    requireFolderWrite: vi.fn(),
  }
})
vi.mock('@/lib/projects/service', () => ({ listProjects: vi.fn(async () => []) }))
vi.mock('@/lib/knowledge/embeddings', async (original) => ({ ...(await original<typeof import('@/lib/knowledge/embeddings')>()), embedNotes: async () => null }))
vi.mock('@/lib/documents/quarantine-reviewers', () => ({ mayReviewQuarantine: vi.fn(async () => false) }))
vi.mock('@/lib/sharing/directory', () => ({
  loadOrganizationDirectory: vi.fn(
    async () => new Map(['lena', 'timo', 'nora', 'vera'].map((id) => [id, { userId: id, name: id[0].toUpperCase() + id.slice(1), email: '', profilePictureUrl: null }]))
  ),
}))

import { runAsActingSession, type ActingOrigin } from '@/lib/agent-api/acting-session'
import { eraseDocument } from '@/lib/documents/forget'
import { applierOrigin } from '@/lib/proposals/applier-origin'
import { everyClearedField, everyDecidedField, everyRecordedField, yesTo } from '@/app/dev/_fixtures/decision-fields'
import { decisionChangeInWords } from './asked-in-words'
import { keepAskedOf, onConfirmationAsked, onDecisionAnswered, onReminded, onReturned, onSaidOver } from './notices'
import { waitingDecisionsOf } from './waiting-repository'
import { decisionsAwaitedBy, remindOfDecision } from './reminders'
import { listDecisions, readDecision } from './reading'
import { answerDecisions, correctDecision, decideQuestion, recordDecision, setAttached, setReplaced } from './service'
import { readDecisionFolders, renameDecisionFolder } from './folders'
import type { DecisionAnswerRequest, DecisionView, RecordDecisionRequest, SetAttachedRequest } from './wire'

const url = process.env.TEST_DATABASE_URL
const ORG = `org_decision_service_${Date.now()}`
interface NewDocument { name?: string; folderId?: string | null; contentHash?: string; contentType?: string }
const context = { projectId: '', newDocument: async (_given: NewDocument = {}): Promise<string> => '', run: async (_statement: SQL): Promise<unknown> => undefined }
const attach = async (userId: string, { id, revision }: DecisionView, given: Omit<SetAttachedRequest, 'revision'>) =>
  (await setAttached(sessionOf(userId), context.projectId, id, { revision, ...given })).decision
const lyingFor = async (userId: string, id: string) =>
  (await seenBy(userId, id)).sources.map(({ state: standing, documentName, documentId }) => [standing, documentName, documentId !== null])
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
    context.run = (statement) => inOrg(() => getDb().execute(statement))
    context.newDocument = async ({ name = `${randomUUID()}.pdf`, folderId = null, contentHash = 'first', contentType = 'application/pdf' } = {}) => {
      const [document] = [
        ...(await inOrg(() =>
          getDb().execute<{ id: string }>(sql`insert into documents
              (organization_id, project_id, scope, filename, file_id, collection_name, created_by, status, screening_outcome, folder_id, content_hash, screened_hash, content_type)
            values (${ORG}, ${context.projectId}::uuid, 'project', ${name}, ${randomUUID()}, ${`proj_${ORG}`}, 'lena', 'completed', 'clean', ${folderId}, ${contentHash}, ${contentHash}, ${contentType}) returning id`)
        )),
      ]
      return String(document.id)
    }
    await context.run(sql`insert into project_folders (id, project_id, organization_id, name, path, access_mode, access_changed_by, access_changed_at)
      values (${FEES}, ${context.projectId}::uuid, ${ORG}, 'Honorar', 'Honorar', 'custom', 'lena', now()), (${PLANS}, ${context.projectId}::uuid, ${ORG}, 'Pläne', 'Pläne', 'inherit', null, null)`)
  })
  afterAll(async () => {
    const [{ getDb }, { withTenant }] = await Promise.all([import('@/lib/db'), import('@/lib/db/tenant-context')])
    await withTenant({ organizationId: ORG, userId: 'lena' }, () => getDb().execute(sql`delete from projects where organization_id = ${ORG}`))
    vi.unstubAllEnvs()
  })
  beforeEach(() => {
    vi.clearAllMocks()
    state.closed = false
    state.readsFees.clear()
    state.promises.clear()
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

    it('may not touch what a person confirmed, except to sort it', async () => {
      const [facade, roof] = await Promise.all(['Fassade in Lärche', 'Flachdach'].map((statement) => record('lena', { statement, decidedByUserId: 'me' })))
      const correct = (change: object) => asAgentOf('lena', () => correctDecision(sessionOf('lena'), context.projectId, facade.id, { revision: 1, ...change }))
      for (const change of [{ statement: 'Fassade in Faserzement' }, { reason: 'x' }, { decidedOn: '2026-01-01' }]) {
        await expect(correct(change)).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      }
      const replaces = [roof.id]
      await expect(asAgentOf('lena', () => setReplaced(sessionOf('lena'), context.projectId, facade.id, { revision: 1, replaces }))).rejects.toMatchObject({
        code: 'PERSON_DECISION_REQUIRED',
      })
      expect((await seenBy('lena', roof.id)).standing).toBe('confirmed')
      expect((await correct({ folder: 'Fassade' })).decision).toMatchObject({ statement: 'Fassade in Lärche', folder: 'Fassade', standing: 'confirmed' })
    })

    it('puts what is stored before the person, never its own words', async () => {
      const old = await record('lena', { statement: 'Heizkörper', decidedByUserId: 'me' })
      const waiting = await record('timo', {
        statement: 'Fußbodenheizung', decidedByUserId: 'nora', decidedOn: '2026-12-01', replaces: [old.id],
      })
      const ask = (operation: string, body: object) =>
        decisionChangeInWords(sessionOf('nora'), operation, { params: { id: context.projectId, decisionId: waiting.id }, body })
      const yes = { decisionId: waiting.id, revision: 1, answer: 'yes', statement: 'Fußbodenheizung überall' }
      const [now, before] = [`no. ${waiting.number} "Fußbodenheizung"`, `no. ${old.number} "Heizkörper"`]
      expect(await ask('project-decision-answer', { answers: [yes] })).toBe(
        `- ${now}, decided by you on 2026-12-01: yes, it was decided so. From then on it takes the place of ${before}. ` +
          'It changes the wording from "Fußbodenheizung" to "Fußbodenheizung überall".'
      )
      expect(await ask('project-decision-replaces-set', { revision: 1, replaces: [] })).toBe(
        `- ${now} takes the place of nothing. Until now it took the place of ${before}.`
      )
      expect(await ask('project-decision-correct', { revision: 1, reason: 'Leiser' })).toBe(`- ${now}, a correction of the reason to "Leiser".`)
      expect(await ask('project-decision-record', { statement: 'Bad mit Fenster', decidedByName: 'Bauherrin' })).toBe(
        '- A new decision: "Bad mit Fenster", decided by Bauherrin. It does not hold until Lena confirms it. No document shows it.'
      )
      await expect(ask('project-decision-answer', { answers: [{ ...yes, revision: 2 }] })).rejects.toMatchObject(refusedWith('decision-moved-on'))
    })

    it('carries the person’s own yes, once they gave it', async () => {
      const waiting = await record('timo', { statement: 'Geländer verzinkt', decidedByUserId: 'nora' })
      await asAgentOf('nora', () => answer('nora', waiting, { answer: 'yes' }), { decisionSource: 'elicitation' })
      const { decision, history } = await readDecision(sessionOf('timo'), context.projectId, waiting.id)
      expect(decision).toMatchObject({ standing: 'confirmed', confirmedByName: 'Nora' })
      expect(history.at(-1)).toMatchObject({ act: 'confirmed', byName: 'Nora', byAgent: false, source: 'elicitation' })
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

    it('opens the question again when its answer is denied, and keeps that answer in the history', async () => {
      const old = await record('lena', { statement: 'Sockel verputzt', decidedByUserId: 'me' })
      const question = await record('timo', { statement: 'Klinker oder Putz?', open: true })
      const given = { revision: 1, statement: 'Klinker', decidedByUserId: 'lena' }
      const { decision: proposed } = await decideQuestion(sessionOf('nora'), context.projectId, question.id, given)
      const { decision } = await setReplaced(sessionOf('lena'), context.projectId, proposed.id, { revision: 2, replaces: [old.id] })
      const { answered } = await answer('lena', decision, { answer: 'no' })
      expect(answered[0].decision).toMatchObject({ standing: 'open', statement: 'Klinker oder Putz?', decidedByName: null, askedUserId: null, replaces: [] })
      const { decision: seen, history } = await readDecision(sessionOf('nora'), context.projectId, question.id)
      expect(seen.may.decide).toBe(true)
      expect(history.at(-1)).toMatchObject({ act: 'denied', before: { statement: 'Klinker', status: 'unconfirmed' }, replacedBefore: [{ number: old.number }] })
    })

    it('is not needed from an author who takes their own record back, as long as nobody confirmed it', async () => {
      const mistake = await record('timo', { statement: 'Falscher Satz', decidedByUserId: 'nora' })
      expect((await seenBy('timo', mistake.id)).may).toMatchObject({ answer: false, withdraw: true })
      expect((await answer('timo', mistake, { answer: 'no' })).answered[0].decision?.standing).toBe('not_decided')
    })

    it('may come from somebody who only reads the project', async () => {
      const waiting = await record('timo', { statement: 'Parkett geölt', decidedByUserId: 'vera' })
      expect((await seenBy('vera', waiting.id)).may).toEqual({ answer: true, unsure: false, putRight: false, takeBack: false, outdate: false, sayOver: false, stillHolds: false, withdraw: false, correct: false, sort: false, decide: false, replace: false, attach: false, remind: false })
      const { answered } = await answer('vera', waiting, { answer: 'yes' })
      expect(answered[0].decision?.standing).toBe('confirmed')
    })

    it('sends it back to whoever wrote it down when the person asked knows nothing of it, until they ask again', async () => {
      const waiting = await record('timo', { statement: 'Klingel mit Kamera', decidedByName: 'Bauherrin' })
      const waitsFor = async (userId: string) =>
        (await listDecisions(sessionOf(userId), context.projectId, { waitingForMe: 'true', limit: 100 })).decisions.some(({ id }) => id === waiting.id)
      expect([(await seenBy('lena', waiting.id)).may.unsure, (await seenBy('timo', waiting.id)).may.unsure]).toEqual([true, false])
      await remindOfDecision(sessionOf('timo'), waiting.id)
      for (const userId of ['timo', 'nora']) await expect(answer(userId, waiting, { answer: 'unsure' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(asAgentOf('lena', () => answer('lena', waiting, { answer: 'unsure' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })

      const [{ decision: returned }] = (await answer('lena', waiting, { answer: 'unsure' })).answered
      expect(returned).toMatchObject({ standing: 'unconfirmed', askedUserId: 'lena', waitsForMe: false, may: { unsure: false, answer: true } })
      expect(returned!.returnedAt).not.toBeNull()
      expect(onReturned).toHaveBeenCalledWith(expect.objectContaining({ id: waiting.id, writtenBy: 'timo' }), 'lena')
      expect(onDecisionAnswered).not.toHaveBeenCalled()
      expect(await seenBy('timo', waiting.id)).toMatchObject({ waitsForMe: true, remindedAt: null, may: { answer: false, unsure: false, correct: true, withdraw: true, remind: true } })
      expect([await waitsFor('timo'), await waitsFor('lena')]).toEqual([true, false])
      expect((await decisionsAwaitedBy(sessionOf('timo'))).map(({ id }) => id)).not.toContain(waiting.id)
      const { history } = await readDecision(sessionOf('timo'), context.projectId, waiting.id)
      expect(history.at(-1)).toMatchObject({ act: 'returned', byName: 'Lena' })

      state.promises.set('lena', new Date('2027-01-04T07:00:00Z'))
      expect((await seenBy('timo', waiting.id)).may.remind).toBe(true)
      await expect(remindOfDecision(sessionOf('timo'), waiting.id)).rejects.toMatchObject(refusedWith('decision-moved-on'))
      expect((await seenBy('timo', waiting.id)).returnedAt).not.toBeNull()
      await remindOfDecision(sessionOf('timo'), waiting.id, { note: 'Baubesprechung vom 3. Dezember' })
      expect(keepAskedOf).toHaveBeenLastCalledWith(expect.anything(), 'timo')
      expect(await seenBy('lena', waiting.id)).toMatchObject({ returnedAt: null, waitsForMe: true, may: { unsure: true } })
      expect([await waitsFor('timo'), await waitsFor('lena')]).toEqual([false, true])
    })

    it('still takes the yes of a lead who remembers after all, and forgets that it was sent back', async () => {
      const waiting = await record('timo', { statement: 'Briefkasten im Zaun', decidedByName: 'Bauherrin' })
      const [{ decision: returned }] = (await answer('lena', waiting, { answer: 'unsure' })).answered
      const [{ decision }] = (await answer('lena', returned!, { answer: 'yes' })).answered
      expect(decision).toMatchObject({ standing: 'confirmed', returnedAt: null })
      expect(keepAskedOf).toHaveBeenCalledWith(expect.anything(), 'timo')
    })

    it('is put right by whoever wrote it down: who did decide it is asked next, and only that', async () => {
      const waiting = await record('timo', { statement: 'Zaun 1,50 m', decidedByName: 'Bauherr' })
      const right = { answer: 'someone_else', decidedByUserId: 'nora', statement: 'Zaun 1,60 m', decidedOn: '2026-12-03' } as const
      expect((await seenBy('timo', waiting.id)).may.putRight).toBe(false)
      await expect(answer('timo', waiting, right)).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await answer('lena', waiting, { answer: 'unsure' })
      const returned = await seenBy('timo', waiting.id)
      expect([returned.may.putRight, (await seenBy('vera', waiting.id)).may.putRight]).toEqual([true, false])
      for (const given of ['yes', 'outdated', 'unsure'] as const) await expect(answer('timo', returned, { answer: given })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(answer('nora', returned, right)).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(asAgentOf('timo', () => answer('timo', returned, right))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      const words = await decisionChangeInWords(sessionOf('timo'), 'project-decision-answer', {
        params: { id: context.projectId }, body: { answers: [{ decisionId: returned.id, revision: returned.revision, ...right }] },
      })
      expect(words).toContain('Nora decided it, not Bauherr.')

      const [{ decision }] = (await answer('timo', returned, right)).answered
      expect(decision).toMatchObject({ standing: 'unconfirmed', statement: 'Zaun 1,60 m', decidedByName: 'Nora', askedUserId: 'nora', returnedAt: null, waitsForMe: false, may: { putRight: false } })
      expect(onConfirmationAsked).toHaveBeenLastCalledWith(expect.objectContaining({ askedUserId: 'nora', statement: 'Zaun 1,60 m' }), 'timo')
      expect(keepAskedOf).toHaveBeenCalledWith(expect.anything(), 'timo')
    })

    it('asks the same lead again in other words, when only the words were wrong', async () => {
      const waiting = await record('timo', { statement: 'Beet entfällt', decidedByName: 'Bauherr' })
      const [{ decision: returned }] = (await answer('lena', waiting, { answer: 'unsure' })).answered
      const [{ decision }] = (await answer('timo', returned!, { answer: 'someone_else', decidedByName: 'Bauherr', statement: 'Beet wird kleiner' })).answered
      expect(decision).toMatchObject({ standing: 'unconfirmed', statement: 'Beet wird kleiner', askedUserId: 'lena', returnedAt: null })
      expect((await seenBy('lena', waiting.id)).may.unsure).toBe(true)
    })

    it('knows nothing only about what others say', async () => {
      const own = await record('timo', { statement: 'Hecke Hainbuche', decidedByUserId: 'nora' })
      expect((await seenBy('nora', own.id)).may).toMatchObject({ answer: true, unsure: false })
    })

    it('passes it on to who did decide', async () => {
      const waiting = await record('timo', { statement: 'Türen in Eiche', decidedByUserId: 'nora' })
      const { answered } = await answer('nora', waiting, { answer: 'someone_else', decidedByName: 'Bauherrin' })
      expect(answered[0].decision).toMatchObject({ standing: 'unconfirmed', askedUserId: 'lena', decidedByName: 'Bauherrin', decidedByUserId: null })
    })

    it('says all it does before a lead agrees that somebody else decided, since it then holds at once', async () => {
      const old = await record('timo', { statement: 'Heizung Gas', decidedByUserId: 'me', appliesTo: 'Haus B' })
      const given = { statement: 'Heizung Pellets', decidedByUserId: 'lena', appliesTo: 'Haus B', reason: 'Billiger', replaces: [old.id], internal: true }
      const waiting = await record('timo', given)
      const words = (userId: string, decider: object) =>
        decisionChangeInWords(sessionOf(userId), 'project-decision-answer', {
          params: { id: context.projectId },
          body: { answers: [{ decisionId: waiting.id, revision: waiting.revision, answer: 'someone_else', ...decider }] },
        })
      const said = await words('lena', { decidedByName: 'Bauherrin' })
      expect(said).toContain(`no. ${waiting.number} "Heizung Pellets": Bauherrin decided it, not you. With this yes it holds.`)
      for (const part of [`takes the place of no. ${old.number} "Heizung Gas" (only for "Haus B").`, 'Reason: "Billiger".', 'No document shows it.', 'It is internal']) expect(said).toContain(part)
      expect(await words('lena', { decidedByUserId: 'me' })).toContain('you decided it. With this yes it holds.')
      expect(await words('lena', { decidedByUserId: 'nora' })).toMatch(/It does not hold until .+ confirms it\./)
      expect((await answer('lena', waiting, { answer: 'someone_else', decidedByName: 'Bauherrin' })).answered[0].decision?.standing).toBe('confirmed')
      expect((await seenBy('timo', old.id)).standing).toBe('replaced')
    })

    it('goes through although the person no longer reads an internal decision they passed on', async () => {
      const waiting = await record('timo', { statement: 'Abzug 3 %', decidedByUserId: 'nora', internal: true })
      expect((await answer('nora', waiting, { answer: 'someone_else', decidedByName: 'Bauherrin' })).answered).toEqual([
        { decisionId: waiting.id, decision: null, refused: null },
      ])
      expect((await seenBy('lena', waiting.id)).askedUserId).toBe('lena')
    })

    it('is taken back by whoever gave it, and what it had replaced holds again', async () => {
      const old = await record('timo', { statement: 'Traufe 3,10 m', decidedByUserId: 'me' })
      const waiting = await record('timo', { statement: 'Traufe 3,40 m', decidedByUserId: 'nora', replaces: [old.id] })
      const [yes] = (await answer('nora', waiting, { answer: 'yes' })).answered
      expect(yes.decision?.may.takeBack).toBe(true)
      expect((await seenBy('lena', waiting.id)).may.takeBack).toBe(false)
      for (const userId of ['timo', 'lena']) await expect(answer(userId, yes.decision!, { answer: 'take_back' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(asAgentOf('nora', () => answer('nora', yes.decision!, { answer: 'take_back' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      const words = await decisionChangeInWords(sessionOf('nora'), 'project-decision-answer', {
        params: { id: context.projectId }, body: { answers: [{ decisionId: waiting.id, revision: yes.decision!.revision, answer: 'take_back' }] },
      })
      expect(words).toContain(`In its place holds again: no. ${old.number} "Traufe 3,10 m".`)
      const [back] = (await answer('nora', yes.decision!, { answer: 'take_back' })).answered
      expect(back.decision).toMatchObject({ standing: 'unconfirmed', askedUserId: 'nora', waitsForMe: true, confirmedByName: null })
      expect((await seenBy('timo', old.id)).standing).toBe('confirmed')
      const { history } = await readDecision(sessionOf('timo'), context.projectId, waiting.id)
      expect(history.map(({ act }) => act)).toEqual(['recorded', 'confirmed', 'taken_back'])
      await expect(answer('nora', back.decision!, { answer: 'take_back' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
    })

    it('says of one that waits that it was decided once and no longer holds: nothing is confirmed, nothing replaced, everybody reads it as history', async () => {
      const oak = await record('timo', { statement: 'Zimmertüren in Eiche, 90 cm', decidedByUserId: 'me', folder: 'Zimmertüren' })
      const spruce = await record('timo', { statement: 'Zimmertüren in Fichte', decidedByUserId: 'nora', folder: 'Zimmertüren', replaces: [oak.id] })
      const given = { decisionId: spruce.id, revision: spruce.revision, answer: 'outdated' as const }
      const words = (userId: string) => decisionChangeInWords(sessionOf(userId), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [given] } })
      expect(await words('nora')).toContain('it was decided so once and no longer holds. It is not confirmed, takes the place of nothing')
      expect(await words('nora')).toContain(`Still holding: no. ${oak.number} "Zimmertüren in Eiche, 90 cm".`)
      await expect(words('timo')).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(answer('timo', spruce, { answer: 'outdated' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(asAgentOf('nora', () => answer('nora', spruce, { answer: 'outdated' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      const [{ decision }] = (await answer('nora', spruce, { answer: 'outdated' })).answered
      expect(decision).toMatchObject({ standing: 'outdated', decidedByUserId: 'nora', confirmedByName: null, askedName: null, replaces: [], waitsForMe: false })
      expect(decision?.may).toMatchObject({ answer: false, takeBack: false, correct: false, replace: false, sort: true })
      expect(onDecisionAnswered).toHaveBeenCalledWith(expect.objectContaining({ id: spruce.id }), 'outdated', 'nora')
      expect(await seenBy('timo', oak.id)).toMatchObject({ standing: 'confirmed', replacedBy: [] })
      expect((await seenBy('vera', spruce.id)).standing).toBe('outdated')
      const { history } = await readDecision(sessionOf('timo'), context.projectId, spruce.id)
      expect(history.at(-1)).toMatchObject({ act: 'outdated', byName: 'Nora' })
      const { folders } = await listDecisions(sessionOf('timo'), context.projectId, { limit: 5 })
      expect(folders).toContainEqual({ name: 'Zimmertüren', holds: 1, unconfirmed: 0, open: 0, replaced: 0, outdated: 1 })
      await expect(answer('nora', decision!, { answer: 'outdated' })).rejects.toMatchObject(refusedWith('not-waiting-for-an-answer'))
      await expect(record('nora', { statement: 'Zimmertüren in Esche', decidedByUserId: 'me', replaces: [spruce.id] })).rejects.toMatchObject(refusedWith('nothing-to-replace'))
    })

    describe('ends one that holds', () => {
      const ending = (userId: string, { id, revision }: DecisionView, given: Pick<DecisionAnswerRequest, 'answer' | 'replacedBy'>) =>
        decisionChangeInWords(sessionOf(userId), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [{ decisionId: id, revision, ...given }] } })
      const chain = async (word: string) => {
        const oil = await record('timo', { statement: `${word} Ölkessel`, decidedByUserId: 'me' })
        return { oil, gas: await record('nora', { statement: `${word} Gaskessel`, decidedByUserId: 'me', replaces: [oil.id] }) }
      }

      it('without a new sentence: it stays as history with who confirmed it, and what it had replaced does not hold again', async () => {
        const { oil, gas } = await chain('Heizhaus')
        expect([gas.may.outdate, (await seenBy('lena', gas.id)).may.outdate, (await seenBy('timo', gas.id)).may.outdate]).toEqual([true, true, false])
        const forNora = await record('timo', { statement: 'Heizhaus Ziegelboden', decidedByUserId: 'nora' })
        expect((await answer('lena', forNora, { answer: 'yes' })).answered[0].decision?.confirmedByName).toBe('Lena')
        expect((await seenBy('nora', forNora.id)).may).toMatchObject({ outdate: true, takeBack: false })
        await expect(answer('timo', gas, { answer: 'outdated' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
        await expect(asAgentOf('nora', () => answer('nora', gas, { answer: 'outdated' }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
        expect(await ending('nora', gas, { answer: 'outdated' })).toContain('it holds today and no longer does from now on. Nothing recorded takes its place.')
        const [{ decision }] = (await answer('lena', gas, { answer: 'outdated' })).answered
        expect(decision).toMatchObject({ standing: 'outdated', confirmedByName: 'Nora', replaces: [{ decisionId: oil.id }], may: { outdate: false, takeBack: true, answer: false } })
        expect(onDecisionAnswered).toHaveBeenCalledWith(expect.objectContaining({ id: gas.id, confirmedBy: 'nora' }), 'outdated', 'lena')
        expect(await seenBy('timo', oil.id)).toMatchObject({ standing: 'replaced', nowHolds: [] })
      })

      it('and is undone by the people who may end it', async () => {
        const { oil, gas } = await chain('Nebenhaus')
        const [{ decision }] = (await answer('nora', gas, { answer: 'outdated' })).answered
        await expect(answer('timo', decision!, { answer: 'take_back' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
        expect(await ending('nora', decision!, { answer: 'take_back' })).toContain('ending it was a mistake. It holds again, unless another')
        const [again] = (await answer('nora', decision!, { answer: 'take_back' })).answered
        expect(again.decision).toMatchObject({ standing: 'confirmed', confirmedByName: 'Nora' })
        expect((await seenBy('timo', oil.id)).nowHolds).toMatchObject([{ decisionId: gas.id }])
        const { history } = await readDecision(sessionOf('timo'), context.projectId, gas.id)
        expect(history.map(({ act, before }) => [act, before.status])).toEqual([['recorded', undefined], ['outdated', 'confirmed'], ['held_again', 'outdated']])
      })

      it('in favour of one that holds already, which only somebody behind the ended one has to say', async () => {
        const { oil, gas } = await chain('Mühle')
        const shingles = await record('timo', { statement: 'Mühle Dachziegel', decidedByUserId: 'me' })
        const pump = await record('timo', { statement: 'Mühle Wärmepumpe', decidedByUserId: 'me', replaces: [shingles.id] })
        const proposed = await record('timo', { statement: 'Mühle Pellets', decidedByUserId: 'nora' })
        for (const replacedBy of [proposed.id, gas.id, oil.id, randomUUID()]) {
          await expect(answer('nora', gas, { answer: 'outdated', replacedBy })).rejects.toMatchObject(refusedWith('replacement-does-not-hold'))
        }
        await expect(answer('nora', proposed, { answer: 'outdated', replacedBy: pump.id })).rejects.toMatchObject(refusedWith('nothing-to-replace'))
        expect(await ending('nora', gas, { answer: 'outdated', replacedBy: pump.id })).toContain(`no. ${pump.number} "Mühle Wärmepumpe" takes its place.`)
        const [{ decision }] = (await answer('nora', gas, { answer: 'outdated', replacedBy: pump.id })).answered
        expect(decision).toMatchObject({ standing: 'outdated', nowHolds: [{ decisionId: pump.id }], may: { outdate: false, takeBack: true } })
        expect(onDecisionAnswered).toHaveBeenCalledWith(expect.objectContaining({ id: pump.id, confirmedBy: 'timo' }), 'replaces_another', 'nora')
        const replacedBy = async (id: string) => (await seenBy('timo', id)).replaces.map(({ decisionId }) => decisionId).sort()
        expect(await replacedBy(pump.id)).toEqual([shingles.id, gas.id].sort())
        const lastOf = async (id: string) => (await readDecision(sessionOf('timo'), context.projectId, id)).history.at(-1)
        expect([await lastOf(gas.id), await lastOf(pump.id)]).toMatchObject([{ act: 'outdated', byName: 'Nora' }, { act: 'replaces_set', byName: 'Nora', replacedBefore: [{ decisionId: shingles.id }] }])

        const [undone] = (await answer('nora', decision!, { answer: 'take_back' })).answered
        expect(undone.decision).toMatchObject({ standing: 'confirmed', replacedBy: [], may: { outdate: true } })
        expect(await replacedBy(pump.id)).toEqual([shingles.id])
        await answer('nora', undone.decision!, { answer: 'outdated', replacedBy: pump.id })
        await answer('timo', await seenBy('timo', pump.id), { answer: 'take_back' })
        expect(await seenBy('nora', gas.id)).toMatchObject({ standing: 'outdated', nowHolds: [] })
      })

      it('in favour of another only by somebody who may write in the project, though a reader ends their own', async () => {
        const gate = await record('timo', { statement: 'Tor bleibt', decidedByUserId: 'vera' })
        const [{ decision: own }] = (await answer('vera', gate, { answer: 'yes' })).answered
        const barrier = await record('nora', { statement: 'Schranke kommt', decidedByUserId: 'me' })
        await expect(ending('vera', own!, { answer: 'outdated', replacedBy: barrier.id })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
        await expect(answer('vera', own!, { answer: 'outdated', replacedBy: barrier.id })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
        const [{ decision: ended }] = (await answer('lena', own!, { answer: 'outdated', replacedBy: barrier.id })).answered
        await expect(answer('vera', ended!, { answer: 'take_back' })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
        const [{ decision: again }] = (await answer('lena', ended!, { answer: 'take_back' })).answered
        expect((await answer('vera', again!, { answer: 'outdated' })).answered[0].decision?.standing).toBe('outdated')
      })

      it('and lets a later one say what it took the place of, also when that one waited meanwhile', async () => {
        const { oil, gas } = await chain('Scheune')
        const pump = await record('timo', { statement: 'Scheune Wärmepumpe', decidedByUserId: 'nora', replaces: [gas.id] })
        await answer('nora', gas, { answer: 'outdated' })
        await answer('nora', pump, { answer: 'yes' })
        expect(await seenBy('timo', gas.id)).toMatchObject({ standing: 'outdated', nowHolds: [{ decisionId: pump.id }], replacedBy: [{ decisionId: pump.id }] })
        expect((await seenBy('timo', oil.id)).nowHolds).toMatchObject([{ decisionId: pump.id }])
      })

      it('and names what is recorded for it afterwards, so that undoing the end does not bring it back', async () => {
        const { gas } = await chain('Tenne')
        const [{ decision: over }] = (await answer('nora', gas, { answer: 'outdated' })).answered
        const pump = await record('timo', { statement: 'Tenne Wärmepumpe', decidedByUserId: 'me', replaces: [gas.id] })
        expect(await seenBy('nora', gas.id)).toMatchObject({ standing: 'outdated', nowHolds: [{ decisionId: pump.id }] })
        vi.mocked(onDecisionAnswered).mockClear()
        const [{ decision: undone }] = (await answer('nora', over!, { answer: 'take_back' })).answered
        expect(undone).toMatchObject({ standing: 'replaced', nowHolds: [{ decisionId: pump.id }] })
        expect(onDecisionAnswered).not.toHaveBeenCalled()
      })

      it('never lets it hold beside the one that took its place, whichever is said first', async () => {
        const { gas } = await chain('Stall')
        const pump = await record('nora', { statement: 'Stall Wärmepumpe', decidedByUserId: 'me' })
        await Promise.allSettled([answer('nora', gas, { answer: 'outdated' }), answer('lena', gas, { answer: 'outdated', replacedBy: pump.id })])
        const ended = await seenBy('nora', gas.id)
        expect(ended.standing).toBe('outdated')
        expect((await seenBy('nora', pump.id)).standing).toBe('confirmed')
      })
    })

    describe('taken back while a later one waits to replace it', () => {
      const chain = async (word: string) => {
        const first = await record('timo', { statement: `${word} Putz`, decidedByUserId: 'me' })
        const second = await record('nora', { statement: `${word} Stein`, decidedByUserId: 'me', replaces: [first.id] })
        const third = await record('timo', { statement: `${word} Blech`, decidedByUserId: 'nora', replaces: [second.id] })
        return { first, second, third }
      }
      const standings = (ids: { id: string }[]) => Promise.all(ids.map(async ({ id }) => (await seenBy('timo', id)).standing))
      const askedOf = (userId: string, given: object) => decisionChangeInWords(sessionOf(userId), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [given] } })

      it('refuses the plain yes, before the person is asked as well, and takes one that says what it replaces now', async () => {
        const { first, second, third } = await chain('Mauer')
        await answer('nora', second, { answer: 'take_back' })
        const yes = { decisionId: third.id, revision: third.revision, answer: 'yes' }
        await expect(answer('nora', third, { answer: 'yes' })).rejects.toMatchObject(refusedWith('replaced-no-longer-holds'))
        await expect(askedOf('nora', yes)).rejects.toMatchObject(refusedWith('replaced-no-longer-holds'))
        expect(await askedOf('nora', { ...yes, replaces: [first.id] })).toContain(`takes the place of no. ${first.number} "Mauer Putz". `.trim())
        const [done] = (await answer('nora', third, { answer: 'yes', replaces: [first.id] })).answered
        expect(done.decision?.replaces.map(({ decisionId }) => decisionId)).toEqual([first.id])
        expect(await standings([first, second, third])).toEqual(['replaced', 'unconfirmed', 'confirmed'])
      })

      it('lets it be passed on as it stands, and a lead who confirms it for a client say what it replaces now', async () => {
        const { first, second, third } = await chain('Decke')
        await answer('nora', second, { answer: 'take_back' })
        const onTo = (given: object) => ({ decisionId: third.id, revision: third.revision, answer: 'someone_else' as const, ...given })
        expect(await askedOf('nora', onTo({ decidedByUserId: 'vera' }))).toContain('does not hold until')
        const early = onTo({ decidedByUserId: 'vera', replaces: [first.id] })
        await expect(askedOf('nora', early)).rejects.toMatchObject(refusedWith('nothing-to-replace'))
        await expect(answer('nora', third, { answer: 'someone_else', decidedByUserId: 'vera', replaces: [first.id] })).rejects.toMatchObject(refusedWith('nothing-to-replace'))
        await expect(askedOf('lena', onTo({ decidedByName: 'Bauherrin' }))).rejects.toMatchObject(refusedWith('replaced-no-longer-holds'))
        await expect(answer('lena', third, { answer: 'someone_else', decidedByName: 'Bauherrin' })).rejects.toMatchObject(refusedWith('replaced-no-longer-holds'))
        expect(await askedOf('lena', onTo({ decidedByName: 'Bauherrin', replaces: [first.id] }))).toContain(`takes the place of no. ${first.number} "Decke Putz"`)
        await answer('lena', third, { answer: 'someone_else', decidedByName: 'Bauherrin', replaces: [first.id] })
        expect(await standings([first, second, third])).toEqual(['replaced', 'unconfirmed', 'confirmed'])
      })

      it('never leaves the first and the third holding together, whichever comes first', async () => {
        for (let round = 0; round < 6; round += 1) {
          const { first, second, third } = await chain(`Wand ${round}`)
          await Promise.allSettled([answer('nora', second, { answer: 'take_back' }), answer('nora', third, { answer: 'yes' })])
          const [one, , three] = await standings([first, second, third])
          expect([one, three]).not.toEqual(['confirmed', 'confirmed'])
        }
      })
    })

    it('says that only what nothing else replaces holds again, and asks nobody who did not confirm it', async () => {
      const old = await record('timo', { statement: 'Sockelhöhe 30 cm', decidedByUserId: 'me' })
      const [one] = [await record('nora', { statement: 'Sockelhöhe 40 cm', decidedByUserId: 'me', replaces: [old.id] })]
      await record('lena', { statement: 'Sockelhöhe 45 cm', decidedByUserId: 'me', replaces: [old.id] })
      const words = (userId: string) =>
        decisionChangeInWords(sessionOf(userId), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [{ decisionId: one.id, revision: 1, answer: 'take_back' }] } })
      expect(await words('nora')).not.toContain('holds again')
      await expect(words('timo')).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await answer('nora', one, { answer: 'take_back' })
      expect((await seenBy('timo', old.id)).standing).toBe('replaced')
    })

    it('lets go of an earlier one that covers more by now, once the person says so', async () => {
      const old = await record('nora', { statement: 'Boden Haus C Eiche', decidedByUserId: 'me', appliesTo: 'Haus C' })
      const waiting = await record('timo', { statement: 'Boden Haus C Esche', decidedByUserId: 'vera', appliesTo: 'Haus C', replaces: [old.id] })
      await correctDecision(sessionOf('nora'), context.projectId, old.id, { revision: 1, appliesTo: null })
      await expect(answer('vera', waiting, { answer: 'yes' })).rejects.toMatchObject(refusedWith('covers-more'))
      await expect(answer('vera', waiting, { answer: 'yes', replaces: [old.id] })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      const [done] = (await answer('vera', waiting, { answer: 'yes', replaces: [] })).answered
      expect(done.decision).toMatchObject({ standing: 'confirmed', replaces: [] })
      expect((await seenBy('timo', old.id)).standing).toBe('confirmed')
    })

    it('names who reads an internal one after it is passed on, not who read it before', async () => {
      const waiting = await record('timo', { statement: 'Nachlass Estrich 2 %', decidedByUserId: 'nora', internal: true })
      const words = await decisionChangeInWords(sessionOf('nora'), 'project-decision-answer', {
        params: { id: context.projectId }, body: { answers: [{ decisionId: waiting.id, revision: 1, answer: 'someone_else', decidedByUserId: 'lena' }] },
      })
      expect(words).toContain('It is internal: from then on only Timo, Lena read it. You no longer read it then.')
    })

    it('goes by who wrote the answer to a question and when, not by who asked it', async () => {
      const question = await record('timo', { statement: 'Welcher Hallenboden?', open: true })
      await context.run(sql`update project_decisions set created_at = '2026-10-14T09:00:00Z', written_at = '2026-10-14T09:00:00Z' where id = ${question.id}::uuid`)
      const { decision } = await decideQuestion(sessionOf('nora'), context.projectId, question.id, { revision: 1, statement: 'Hallenboden Linoleum', decidedByUserId: 'lena' })
      expect(decision).toMatchObject({ createdByName: 'Nora', questionByName: 'Timo', questionAt: '2026-10-14T09:00:00.000Z' })
      expect(decision.createdAt > '2026-10-15').toBe(true)
      expect(decision.may).toMatchObject({ correct: true, withdraw: true })
      expect((await seenBy('timo', question.id)).may).toMatchObject({ correct: false, withdraw: false })
      const [denied] = (await answer('lena', decision, { answer: 'no' })).answered
      expect(denied.decision).toMatchObject({ standing: 'open', createdByName: 'Timo', createdAt: '2026-10-14T09:00:00.000Z' })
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
      const change = (userId: string, input: { statement?: string; folder?: string }, revision = 1) =>
        correctDecision(sessionOf(userId), context.projectId, decision.id, { revision, ...input })
      await expect(change('timo', { statement: 'Attika 90 cm' })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await expect(change('lena', { statement: 'Attika 90 cm' })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await change('timo', { folder: 'Dach' })
      expect((await change('nora', { statement: 'Attika 90 cm' }, 2)).decision).toMatchObject({ statement: 'Attika 90 cm', folder: 'Dach', standing: 'confirmed' })
      await expect(change('nora', { statement: 'Attika 80 cm' }, 2)).rejects.toMatchObject(refusedWith('decision-moved-on'))
    })

    it('lets a lead say what a colleague’s decision replaces, and keeps the question beside the answer', async () => {
      const earlier = await record('lena', { statement: 'Heizung: Pellets', decidedByUserId: 'me' })
      const question = await record('timo', { statement: 'Heizung noch einmal?', open: true })
      const { decision } = await decideQuestion(sessionOf('nora'), context.projectId, question.id, { revision: 1, statement: 'Heizung: Wärmepumpe', decidedByUserId: 'me' })
      expect(decision).toMatchObject({ standing: 'confirmed', question: 'Heizung noch einmal?', number: question.number })
      const replaces = { revision: decision.revision, replaces: [earlier.id] }
      expect([(await seenBy('timo', decision.id)).may.replace, (await seenBy('lena', decision.id)).may.replace]).toEqual([false, true])
      await expect(setReplaced(sessionOf('timo'), context.projectId, decision.id, replaces)).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      await setReplaced(sessionOf('lena'), context.projectId, decision.id, replaces)
      expect(await seenBy('timo', earlier.id)).toMatchObject({ standing: 'replaced', replacedBy: [{ number: decision.number, confirmed: true }] })
    })

    it('names what holds at the end where the one that replaced it was replaced as well', async () => {
      const first = await record('lena', { statement: 'Lüftung zentral', decidedByUserId: 'me' })
      const second = await record('lena', { statement: 'Lüftung je Wohnung', decidedByUserId: 'me', replaces: [first.id] })
      expect((await seenBy('timo', first.id)).nowHolds.map(({ number }) => number)).toEqual([second.number])
      const third = await record('lena', { statement: 'Lüftung nur Bäder', decidedByUserId: 'me', replaces: [second.id] })
      const waiting = await record('lena', { statement: 'Keine Lüftung', decidedByUserId: 'nora', replaces: [third.id] })
      expect(await seenBy('timo', first.id)).toMatchObject({ replacedBy: [{ number: second.number, holds: false }], nowHolds: [{ number: third.number, holds: true }] })
      expect((await seenBy('timo', third.id)).nowHolds).toEqual([])
      await answer('nora', waiting, { answer: 'yes' })
      expect((await seenBy('timo', first.id)).nowHolds.map(({ number }) => number)).toEqual([waiting.number])
    })

    it('is recorded once though sent twice', async () => {
      const input = { newDecisionId: randomUUID(), statement: 'Blitzschutz Klasse III', decidedByName: 'Elektroplaner' }
      const [first, second] = [await record('timo', input), await record('timo', input)]
      expect(second.id).toBe(first.id)
      expect(vi.mocked(onConfirmationAsked)).toHaveBeenCalledTimes(1)
    })
  })

  describe('what lies with a decision', () => {
    const erase = (documentId: string) =>
      eraseDocument(documentId, ORG, async (tx) => (await tx.execute(sql`delete from documents where id = ${documentId}::uuid returning id`)).length)

    it('lies there from the start, each document once, a page told from a file', async () => {
      const [plan, page] = [await context.newDocument({ name: 'Fassade.pdf' }), await context.newDocument({ name: 'Varianten.md', contentType: 'text/markdown' })]
      const decision = await record('timo', { statement: 'Fassade in Lärche', source: { quote: 'Lärche', documentId: plan }, documentIds: [page, plan] })
      expect(decision.sources).toMatchObject([
        { quote: 'Lärche', documentName: 'Fassade.pdf', kind: 'file', mayTakeOff: false },
        { quote: null, documentName: 'Varianten', kind: 'page', mayTakeOff: true },
      ])
      expect((await listDecisions(sessionOf('nora'), context.projectId, { limit: 200 })).decisions.find(({ id }) => id === decision.id)?.sources).toHaveLength(2)
    })

    it('is added after the confirming without asking again, and says so', async () => {
      const decision = await record('timo', { statement: 'Sockel 30 cm', decidedByUserId: 'me' })
      const documentId = await context.newDocument({ name: 'Sockeldetail.pdf' })
      const added = await attach('nora', decision, { documentIds: [documentId] })
      expect(added).toMatchObject({ standing: 'confirmed', revision: decision.revision + 1, sources: [{ addedByName: 'Nora' }] })
      expect(await attach('nora', added, { documentIds: [documentId] })).toMatchObject({ revision: added.revision, sources: [{ documentId }] })
    })

    it('is taken off by who attached it, who confirmed the decision or a lead, and stays in the history', async () => {
      const decision = await attach('nora', await record('timo', { statement: 'Attika 1,20 m', decidedByUserId: 'me' }), { documentIds: [await context.newDocument({ name: 'Attika.pdf' })] })
      const [{ id }] = decision.sources
      ROLES.otto = 'project-editor'
      await expect(attach('otto', decision, { takeOff: [id] })).rejects.toMatchObject(refusedWith('not-yours-to-take-off'))
      delete ROLES.otto
      expect((await attach('timo', decision, { takeOff: [id] })).sources).toEqual([])
      const { history } = await readDecision(sessionOf('lena'), context.projectId, decision.id)
      expect(history.map(({ act, attached, takenOff }) => [act, attached, takenOff])).toEqual([
        ['recorded', [], []],
        ['attachments_set', ['Attika.pdf'], []],
        ['attachments_set', [], ['Attika.pdf']],
      ])
    })

    it('never loses the sentence it was found in', async () => {
      const decision = await record('timo', { statement: 'Kein Keller', source: { quote: 'Wir bauen ohne Keller.', documentId: await context.newDocument() } })
      await expect(attach('lena', decision, { takeOff: [decision.sources[0].id] })).rejects.toMatchObject(refusedWith('nothing-to-take-off'))
    })

    it('is changed on a confirmed decision only by the person’s own yes', async () => {
      const documentIds = [await context.newDocument()]
      const [confirmed, waiting] = [await record('timo', { statement: 'Stiege in Stahl', decidedByUserId: 'me' }), await record('timo', { statement: 'Podest in Holz', decidedByName: 'Bauherrin' })]
      await expect(asAgentOf('timo', () => attach('timo', confirmed, { documentIds }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      expect((await asAgentOf('timo', () => attach('timo', waiting, { documentIds }))).sources).toHaveLength(1)
    })

    it('says when it changed since, and gives the version from then', async () => {
      const documentId = await context.newDocument({ name: 'Grundriss EG.pdf' })
      const decision = await record('timo', { statement: 'Küche nach Süden', documentIds: [documentId] })
      const [old, now] = [randomUUID(), randomUUID()]
      await context.run(sql`insert into document_versions (id, organization_id, document_id, project_id, version_number, state, origin, content_hash, created_by, published_at) values
        (${old}, ${ORG}, ${documentId}, ${context.projectId}, 1, 'superseded', 'upload', 'first', 'lena', '2026-10-01T08:00:00Z'), (${now}, ${ORG}, ${documentId}, ${context.projectId}, 2, 'published', 'upload', 'second', 'lena', '2026-10-09T08:00:00Z')`)
      await context.run(sql`update documents set content_hash = 'second', screened_hash = 'second', published_version_id = ${now}::uuid where id = ${documentId}::uuid`)
      expect((await seenBy('nora', decision.id)).sources).toMatchObject([{ state: 'changed', versionId: old, changedAt: '2026-10-09T08:00:00.000Z' }])
    })

    it('keeps its name for everybody once deleted, if everybody could open it to the end', async () => {
      const [open, moved] = [await context.newDocument({ name: 'Ansicht.pdf', folderId: PLANS }), await context.newDocument({ name: 'Honorar.pdf', folderId: PLANS })]
      const decision = await record('timo', { statement: 'Ansicht freigegeben', documentIds: [open, moved] })
      await context.run(sql`update documents set folder_id = ${FEES}::uuid where id = ${moved}::uuid`)
      await erase(open)
      await erase(moved)
      expect(await lyingFor('nora', decision.id)).toEqual([['deleted', 'Ansicht.pdf', false], ['deleted', null, false]])
      expect(await lyingFor('timo', decision.id)).toEqual([['deleted', 'Ansicht.pdf', false], ['deleted', 'Honorar.pdf', false]])
    })

    it('is said to be in the bin only to who could open it there', async () => {
      state.readsFees.add('lena')
      const [bin, feesBin] = [randomUUID(), randomUUID()]
      const [open, closed] = [await context.newDocument({ name: 'Schnitt.pdf' }), await context.newDocument({ name: 'Stundensatz.pdf', folderId: FEES })]
      const decision = await record('lena', { statement: 'Raumhöhe 2,60 m', documentIds: [open, closed], internal: false })
      await context.run(sql`insert into project_folders (id, project_id, organization_id, name, path, parent_id) values
        (${bin}, ${context.projectId}::uuid, ${ORG}, 'Schnitt', 'Schnitt', null), (${feesBin}, ${context.projectId}::uuid, ${ORG}, 'Stundensatz', 'Honorar/Stundensatz', ${FEES})`)
      await context.run(sql`update documents set folder_id = ${bin}::uuid where id = ${open}::uuid`)
      await context.run(sql`update documents set folder_id = ${feesBin}::uuid where id = ${closed}::uuid`)
      await context.run(sql`update project_folders set deleted_at = now(), deleted_by = 'lena' where id in (${bin}::uuid, ${feesBin}::uuid)`)
      expect(await lyingFor('nora', decision.id)).toEqual([['in-bin', 'Schnitt.pdf', false], ['no-access', null, false]])
      expect(await lyingFor('lena', decision.id)).toEqual([['in-bin', 'Schnitt.pdf', false], ['in-bin', 'Stundensatz.pdf', false]])
    })

    it('is worded for a person asked outside, by the documents’ own names', async () => {
      const decision = await attach('timo', await record('timo', { statement: 'Geländer 1,10 m', decidedByName: 'Bauherrin' }), { documentIds: [await context.newDocument({ name: 'Geländer.pdf' })] })
      const documentId = await context.newDocument({ name: 'Statik Geländer.pdf' })
      const said = (operation: string, body: Record<string, unknown>) => decisionChangeInWords(sessionOf('lena'), operation, { params: { id: context.projectId, decisionId: decision.id }, body })
      expect(await said('project-decision-attachments-set', { revision: decision.revision, documentIds: [documentId], takeOff: [decision.sources[0].id] })).toBe(
        `- no. ${decision.number} "Geländer 1,10 m": attach "Statik Geländer.pdf". Take off "Geländer.pdf".`
      )
      expect(await said('project-decision-answer', { answers: [{ decisionId: decision.id, revision: decision.revision, answer: 'yes' }] })).toContain('With it: "Geländer.pdf".')
    })
  })

  describe('a decision about a part of the project', () => {
    const standing = async (id: string) => (await seenBy('timo', id)).standing

    it('stands beside one that covers more, and ends only one about the same part', async () => {
      const whole = await record('timo', { statement: 'Fenster in Holz', decidedByUserId: 'me' })
      const inB = { decidedByUserId: 'me', appliesTo: 'Haus B' }
      await expect(record('timo', { statement: 'Haus B: Fenster in Alu', ...inB, replaces: [whole.id] })).rejects.toMatchObject(refusedWith('covers-more'))
      const first = await record('timo', { statement: 'Haus B: Fenster in Alu', ...inB })
      const second = await record('timo', { statement: 'Haus B: Fenster in Kunststoff', ...inB, appliesTo: 'haus b', replaces: [first.id] })
      expect(second).toMatchObject({ appliesTo: 'Haus B', replaces: [{ decisionId: first.id }] })
      expect([await standing(whole.id), await standing(first.id)]).toEqual(['confirmed', 'replaced'])
      const put = (id: string, revision: number, replaces: string[]) => setReplaced(sessionOf('timo'), context.projectId, id, { revision, replaces })
      await expect(put(second.id, second.revision, [first.id, whole.id])).rejects.toMatchObject(refusedWith('covers-more'))
    })

    it('cannot be confirmed for a part when it was written down as taking the place of the whole', async () => {
      const whole = await record('timo', { statement: 'Türen in Eiche', decidedByUserId: 'me' })
      const waiting = await record('timo', { statement: 'Türen weiß', decidedByUserId: 'nora', replaces: [whole.id] })
      const narrowed = correctDecision(sessionOf('timo'), context.projectId, waiting.id, { revision: 1, appliesTo: 'Haus B' })
      await expect(narrowed).rejects.toMatchObject(refusedWith('covers-more'))
      await answer('nora', waiting, { answer: 'yes' })
      expect(await standing(whole.id)).toBe('replaced')
    })

    it('is corrected by whoever confirmed it, whatever somebody only proposes, and a hidden proposal is never told', async () => {
      const part = await record('nora', { statement: 'Dämmung Hanf', decidedByUserId: 'me', appliesTo: 'Haus B' })
      for (const internal of [false, true]) await record('timo', { statement: 'Dämmung Kork', decidedByUserId: 'lena', appliesTo: 'Haus B', replaces: [part.id], internal })
      const { decision } = await correctDecision(sessionOf('nora'), context.projectId, part.id, { revision: 1, appliesTo: 'Haus C' })
      expect(decision).toMatchObject({ appliesTo: 'Haus C', standing: 'confirmed' })
    })

    it('says so to the person asked, before they agree', async () => {
      const body = { statement: 'Geländer in Stahl', decidedByUserId: 'me', appliesTo: 'Haus C' }
      expect(await decisionChangeInWords(sessionOf('timo'), 'project-decision-record', { params: { id: context.projectId }, body })).toContain('With this yes it holds. It applies only to "Haus C".')
    })
  })

  describe('what already holds, beside what waits', () => {
    it('is on the waiting one until it says that it takes that place, and never names what the reader may not read', async () => {
      const height = await record('nora', { statement: 'Kaminkopf Haus A und B 1,10 m', decidedByUserId: 'me', folder: 'Kaminköpfe' })
      const secret = await record('nora', { statement: 'Kaminkopf Haus C 1,10 m, Mehrkosten trägt das Büro', decidedByUserId: 'me', folder: 'Kaminköpfe', internal: true })
      const other = await record('timo', { statement: 'Kaminkopf Haus B 1,00 m', decidedByUserId: 'lena', folder: 'Kaminköpfe' })
      expect(other.alongside).toEqual([{ decisionId: height.id, number: height.number, statement: height.statement, folder: 'Kaminköpfe', appliesTo: null }])
      expect((await seenBy('nora', other.id)).alongside.map(({ decisionId }) => decisionId)).toContain(secret.id)
      const said = await decisionChangeInWords(sessionOf('lena'), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [{ decisionId: other.id, revision: other.revision, answer: 'yes' }] } })
      expect(said).toContain(`Already confirmed and still holding beside it: no. ${height.number} "Kaminkopf Haus A und B 1,10 m".`)
      const replacing = (await setReplaced(sessionOf('timo'), context.projectId, other.id, { revision: other.revision, replaces: [height.id] })).decision
      expect(replacing.alongside).toEqual([])
      expect(height.alongside).toEqual([])
    })

    it('is listed for everybody without what only the person asking may read', async () => {
      state.readsFees.add('lena')
      const fees = await context.newDocument({ name: 'Honorartafel.pdf', folderId: FEES })
      const seen = await record('lena', { statement: 'Vordach entfällt', decidedByUserId: 'me', documentIds: [fees], internal: false })
      const secret = await record('lena', { statement: 'Vordach: Nachlass 5 %', decidedByUserId: 'me', internal: true, folder: 'Nur intern' })
      const listed = await listDecisions(sessionOf('lena'), context.projectId, { limit: 200, query: 'Vordach', forEverybody: 'true', asFiles: 'true' })
      expect(listed.decisions.map(({ id }) => id)).toEqual([seen.id])
      expect(JSON.stringify(listed)).not.toMatch(/Honorartafel|Nachlass|Nur intern/)
      expect(listed.decisions[0].may).toEqual(Object.fromEntries(Object.keys(seen.may).map((key) => [key, false])))
      const own = await listDecisions(sessionOf('lena'), context.projectId, { limit: 200, query: 'Vordach', asFiles: 'true' })
      expect(own.decisions.map(({ id }) => id).sort()).toEqual([seen.id, secret.id].sort())
    })

    it('takes a capital letter put right on the only one that has the name, and writes nothing for the same words', async () => {
      const decision = await record('timo', { statement: 'Garagentor grau', decidedByUserId: 'me', folder: 'garagentor' })
      const correct = async (revision: number, folder: string) => (await correctDecision(sessionOf('timo'), context.projectId, decision.id, { revision, folder })).decision
      expect(await correct(1, 'Garagentor')).toMatchObject({ folder: 'Garagentor', revision: 2 })
      expect(await correct(2, 'Garagentor')).toMatchObject({ folder: 'Garagentor', revision: 2 })
    })

    it('is found for a sentence nobody recorded yet, by its words before its folder', async () => {
      const fence = await record('timo', { statement: 'Zaun Pausenhof 1,20 m', decidedByUserId: 'me', folder: 'Außenanlagen' })
      const ramp = await record('timo', { statement: 'Rampe Haupteingang mit 6 % Gefälle', decidedByUserId: 'me', folder: 'Außenanlagen' })
      const near = async (nearTo: string, folder?: string) => (await listDecisions(sessionOf('nora'), context.projectId, { limit: 50, nearTo, folder })).decisions.map(({ id }) => id)
      expect(await near('Zaun Pausenhof 1,40 m', 'Außenanlagen')).toEqual([fence.id])
      expect(new Set(await near('Beleuchtung mit Pollern', 'Außenanlagen'))).toEqual(new Set([ramp.id, fence.id]))
    })

    it('is replaced with the same yes, or neither happens', async () => {
      const [ground, height, part] = [
        await record('nora', { statement: 'Geländer Terrasse in Glas', decidedByUserId: 'me' }),
        await record('nora', { statement: 'Geländer Terrasse 1,00 m', decidedByUserId: 'me' }),
        await record('nora', { statement: 'Geländer Terrasse in Holz', decidedByUserId: 'me', appliesTo: 'Haus D' }),
      ]
      const waiting = await record('timo', { statement: 'Geländer Terrasse in Stahl, 1,10 m', decidedByUserId: 'lena', replaces: [ground.id] })
      const yes = (replaces: string[]) => ({ answers: [{ decisionId: waiting.id, revision: waiting.revision, answer: 'yes' as const, replaces }] })
      const words = await decisionChangeInWords(sessionOf('lena'), 'project-decision-answer', { params: { id: context.projectId }, body: yes([height.id]) })
      expect(words).toContain(`From then on it takes the place of no. ${ground.number} "Geländer Terrasse in Glas", no. ${height.number} "Geländer Terrasse 1,00 m".`)
      expect(words).not.toContain('Already confirmed and still holding beside it: no. ' + height.number)
      const open = await record('timo', { statement: 'Terrasse?', open: true })
      await expect(answerDecisions(sessionOf('lena'), context.projectId, yes([height.id, open.id]))).rejects.toMatchObject(refusedWith('nothing-to-replace'))
      expect([(await seenBy('lena', waiting.id)).standing, (await seenBy('lena', height.id)).standing]).toEqual(['unconfirmed', 'confirmed'])
      const { answered } = await answerDecisions(sessionOf('lena'), context.projectId, yes([height.id]))
      expect(answered[0].decision).toMatchObject({ standing: 'confirmed', alongside: [] })
      for (const { id } of [ground, height]) expect((await seenBy('timo', id)).standing).toBe('replaced')
      expect((await seenBy('timo', part.id)).standing).toBe('confirmed')
    })
  })

  describe('reminding whoever has to confirm', () => {
    const waiting = () => record('timo', { statement: 'Sockel in Beton', decidedByUserId: 'nora' })
    const remindedBy = (userId: string, id: string) => remindOfDecision(sessionOf(userId), id)

    it('is for its author and the lead, once a day between them', async () => {
      const decision = await waiting()
      expect([decision.may.remind, (await seenBy('lena', decision.id)).may.remind, (await seenBy('nora', decision.id)).may.remind]).toEqual([true, true, false])
      await expect(remindedBy('nora', decision.id)).rejects.toMatchObject(refusedWith('not-yours-to-remind'))
      expect(await remindOfDecision(sessionOf('timo'), decision.id, { note: 'Der Tischler bestellt am Montag' })).toEqual({ reminded: 1 })
      expect(onReminded).toHaveBeenCalledWith(expect.objectContaining({ id: decision.id, askedUserId: 'nora' }), 'timo', 'Der Tischler bestellt am Montag')
      const after = await seenBy('timo', decision.id)
      expect([after.may.remind, after.remindedAt === null, after.revision]).toEqual([false, false, decision.revision])
      await expect(remindedBy('lena', decision.id)).rejects.toMatchObject(refusedWith('reminded-today'))
      expect(onReminded).toHaveBeenCalledTimes(1)
    })

    it('waits for the day the person named, and starts anew with whoever is asked next', async () => {
      const decision = await waiting()
      state.promises.set('nora', new Date('2027-01-04T07:00:00Z'))
      expect(await seenBy('timo', decision.id)).toMatchObject({ promisedFor: '2027-01-04T07:00:00.000Z', may: { remind: false } })
      await expect(remindedBy('timo', decision.id)).rejects.toMatchObject(refusedWith('answer-promised'))
      state.promises.clear()
      await remindedBy('timo', decision.id)
      await answer('nora', decision, { answer: 'someone_else', decidedByUserId: 'vera' })
      expect(await seenBy('timo', decision.id)).toMatchObject({ askedUserId: 'vera', remindedAt: null, may: { remind: true } })
    })

    it('ends with the answer, and lists for each author only their own', async () => {
      const decision = await waiting()
      const awaited = async (userId: string) => (await decisionsAwaitedBy(sessionOf(userId))).map(({ id }) => id)
      expect(await awaited('timo')).toContain(decision.id)
      expect(await awaited('lena')).not.toContain(decision.id)
      expect(await remindOfDecision(sessionOf('timo'), randomUUID())).toBeNull()
      await answer('nora', decision, { answer: 'yes' })
      expect(await awaited('timo')).not.toContain(decision.id)
      await expect(remindedBy('timo', decision.id)).rejects.toMatchObject(refusedWith('not-waiting-for-an-answer'))
    })
  })

  describe('the folders to choose from', () => {
    it('are the project’s own with what lies in them, and those of other projects this person opens', async () => {
      await record('timo', { statement: 'Bad in Feinsteinzeug', decidedByUserId: 'me', folder: 'Bäder', appliesTo: 'Top 3' })
      const { folders, parts, officeFolders } = await readDecisionFolders(sessionOf('timo'), context.projectId)
      expect(folders).toContainEqual({ name: 'Bäder', holds: 1, unconfirmed: 0, open: 0, replaced: 0, outdated: 0 })
      expect(parts).toContainEqual({ name: 'Top 3', count: 1 })
      expect(officeFolders).toEqual([])
      expect((await listDecisions(sessionOf('timo'), context.projectId, { limit: 200, folder: 'Bäder' })).decisions.map(({ path }) => path)).toEqual([
        expect.stringMatching(/^\/decisions\/Bäder\/\d+-bad-in-feinsteinzeug\.md$/),
      ])
      const asFiles = await listDecisions(sessionOf('timo'), context.projectId, { limit: 200, folder: 'Bäder', asFiles: 'true' })
      expect(asFiles.decisions[0].file).toContain('# "Bad in Feinsteinzeug"')
    })

    it('are renamed by a project lead only, and joined only when that is said, by a person', async () => {
      await record('timo', { statement: 'Dusche bodeneben', decidedByUserId: 'me', folder: 'Sanitaer' })
      const rename = (userId: string, given: { to: string | null; from?: string; join?: boolean }) =>
        renameDecisionFolder(sessionOf(userId), context.projectId, { from: 'Sanitaer', ...given })
      await expect(rename('timo', { to: 'Sanitär' })).rejects.toMatchObject({ status: 403, ...refusedWith('lead-renames-folders') })
      await expect(rename('lena', { to: 'bäder' })).rejects.toMatchObject({ status: 409, ...refusedWith('folder-exists') })
      await expect(asAgentOf('lena', () => rename('lena', { to: 'bäder', join: true }))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      expect(await asAgentOf('lena', () => rename('lena', { to: 'Sanitär' }))).toEqual({ moved: 1 })
      expect(await rename('lena', { from: 'Sanitär', to: 'bäder', join: true })).toEqual({ moved: 1 })
      const { folders } = await readDecisionFolders(sessionOf('timo'), context.projectId)
      expect(folders.map(({ name }) => name)).not.toContain('Sanitär')
      expect(folders).toContainEqual({ name: 'Bäder', holds: 2, unconfirmed: 0, open: 0, replaced: 0, outdated: 0 })
      for (const mixing of [{ from: 'Bäder', to: null }, { from: null, to: 'Rest' }]) {
        const words = decisionChangeInWords(sessionOf('lena'), 'project-decision-folder-rename', { params: { id: context.projectId }, body: mixing })
        expect(await words).toContain(mixing.from === null ? 'into the folder "Rest"' : 'Every decision in the folder "Bäder"')
        await expect(asAgentOf('lena', () => renameDecisionFolder(sessionOf('lena'), context.projectId, mixing))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      }
      expect(await rename('lena', { from: 'Bäder', to: null })).toEqual({ moved: 2 })
    })

    it('keep one spelling and one name however many write at once', async () => {
      const made = await Promise.all(['Estrich', 'ESTRICH', 'estrich'].map((folder) => record('timo', { statement: `${folder} 6 cm`, decidedByUserId: 'me', folder })))
      expect(new Set(made.map(({ folder }) => folder)).size).toBe(1)
      await record('timo', { statement: 'Lüftung zentral', decidedByUserId: 'me', folder: 'Lüftung' })
      const both = await Promise.allSettled([made[0].folder, 'Lüftung'].map((from) => renameDecisionFolder(sessionOf('lena'), context.projectId, { from, to: 'Haustechnik' })))
      expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected'])
      expect(both.find(({ status }) => status === 'rejected')).toMatchObject({ reason: refusedWith('folder-exists') })
    })
  })

  describe('what a person asked outside agrees to', () => {
    const said = (operation: string, body: Record<string, unknown>, decisionId?: string, userId = 'timo') =>
      decisionChangeInWords(sessionOf(userId), operation, { params: { id: context.projectId, ...(decisionId ? { decisionId } : {}) }, body })

    it('holds every field that is stored', async () => {
      const [document, attached] = [await context.newDocument({ name: 'Begehung.pdf' }), await context.newDocument({ name: 'Varianten.pdf' })]
      const earlier = await record('timo', { statement: 'Fassade in Klinker', decidedByUserId: 'me', appliesTo: 'Haus A' })
      const rule = await record('timo', { statement: 'Sockel in Beton', decidedByUserId: 'me' })
      const whole = everyRecordedField({ document, attached, earlier: earlier.id, beside: rule.id })
      const words = await said('project-decision-record', whole.body)
      for (const part of [...whole.read, '2026-10-12', 'internal', 'Begehung.pdf', 'Varianten.pdf', 'Fassade in Klinker', 'Sockel in Beton']) expect(words).toContain(part)

      const { decision } = await recordDecision(sessionOf('timo'), context.projectId, whole.body)
      const asked = await said('project-decision-answer', yesTo(decision.id, decision.revision), undefined, 'lena')
      for (const part of [...whole.read, '2026-10-12', 'Begehung.pdf', 'Varianten.pdf', 'Fassade in Klinker', 'Sockel in Beton']) expect(asked).toContain(part)
    })

    it('holds what a question was decided to be, and what a correction takes away', async () => {
      const question = await record('timo', { statement: 'Welche Fassade?', open: true })
      const { body, read } = everyDecidedField(question.revision)
      const words = await said('project-decision-decide', body, question.id)
      for (const part of [...read, 'Welche Fassade?', '2026-10-12']) expect(words).toContain(part)

      const decided = await record('timo', { statement: 'Dach in Zink', folder: 'Dach', reason: 'Haltbar', decidedOn: '2026-10-01', decidedByName: 'Bauherrin', internal: true, appliesTo: 'Haus A' })
      expect((await said('project-decision-correct', everyClearedField(decided.revision), decided.id))?.match(/to nothing/g)).toHaveLength(4)
    })

    it('stands in the history as a yes given outside, also through a proposal of our own agent', async () => {
      const outside = { decisionSource: 'elicitation' } as const
      const applied = await asAgentOf('timo', async () => applierOrigin({ session: sessionOf('timo'), proposalId: randomUUID() }), outside)
      const decision = await asAgentOf('timo', () => record('timo', { statement: 'Wärmepumpe', decidedByUserId: 'me', source: { quote: 'Vielleicht eine Wärmepumpe.' } }), applied)
      expect((await readDecision(sessionOf('timo'), context.projectId, decision.id)).history).toMatchObject([{ act: 'recorded', source: 'elicitation', byAgent: false }])
    })
  })

  describe('one that somebody says is over', () => {
    const waitingFor = async (userId: string) => (await listDecisions(sessionOf(userId), context.projectId, { limit: 200, waitingForMe: 'true' })).decisions.map(({ id }) => id)
    const saidOver = async (statement: string, note?: string) => {
      const held = await record('nora', { statement, decidedByUserId: 'me' })
      return (await answer('timo', await seenBy('timo', held.id), { answer: 'says_over', note })).answered[0].decision!
    }

    it('goes on holding and waits for whoever confirmed it', async () => {
      const held = await record('nora', { statement: 'Zaun in Lärche', decidedByUserId: 'me' })
      const may = async (userId: string) => (await seenBy(userId, held.id)).may.sayOver
      expect([await may('timo'), await may('nora'), await may('lena'), await may('vera')]).toEqual([true, false, false, false])
      const said = { answer: 'says_over', note: 'Der Bauherr will Metall' } as const
      for (const userId of ['nora', 'lena', 'vera']) await expect(answer(userId, held, said)).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
      await expect(asAgentOf('timo', () => answer('timo', held, said))).rejects.toMatchObject({ code: 'PERSON_DECISION_REQUIRED' })
      expect((await seenBy('timo', held.id)).asksIfOver).toBe('Nora')
      const [{ decision }] = (await answer('timo', held, said)).answered
      expect(keepAskedOf).not.toHaveBeenCalled()
      expect(decision).toMatchObject({ standing: 'confirmed', askedName: null, waitsForMe: false, saidOver: { byName: 'Timo', askedName: 'Nora', note: 'Der Bauherr will Metall' }, may: { sayOver: false, stillHolds: true, outdate: false } })
      expect(onSaidOver).toHaveBeenCalledWith(expect.objectContaining({ id: held.id }), 'nora', 'timo', 'Der Bauherr will Metall')
      expect(await seenBy('nora', held.id)).toMatchObject({ waitsForMe: true, may: { answer: false, outdate: true, stillHolds: true } })
      expect((await waitingDecisionsOf({ organizationId: ORG, projectId: context.projectId }, 'nora')).newest[0]).toMatchObject({ statement: 'Zaun in Lärche', asksIfOver: true, overNote: 'Der Bauherr will Metall' })
      expect([(await waitingFor('nora')).includes(held.id), (await waitingFor('timo')).includes(held.id)]).toEqual([true, false])
      await expect(answer('vera', decision!, { answer: 'still_holds' })).rejects.toMatchObject(refusedWith('not-yours-to-answer'))
    })

    it('is settled by either answer, and the history keeps who said why', async () => {
      const said = await saidOver('Tor in Stahl', 'Zu schwer')
      const [{ decision }] = (await answer('nora', said, { answer: 'still_holds' })).answered
      expect(decision).toMatchObject({ standing: 'confirmed', saidOver: null, waitsForMe: false })
      expect(onDecisionAnswered).toHaveBeenCalledWith(expect.objectContaining({ overSaidBy: 'timo' }), 'still_holds', 'nora')
      expect((await readDecision(sessionOf('vera'), context.projectId, said.id)).history.slice(1)).toMatchObject([{ act: 'said_over', byName: 'Timo', note: 'Zu schwer' }, { act: 'still_holds', byName: 'Nora', note: null }])

      const [{ decision: again }] = (await answer('timo', decision!, { answer: 'says_over' })).answered
      const [{ decision: ended }] = (await answer('nora', again!, { answer: 'outdated' })).answered
      expect(ended).toMatchObject({ standing: 'outdated', saidOver: null })
      expect(onDecisionAnswered).toHaveBeenLastCalledWith(expect.objectContaining({ overSaidBy: 'timo' }), 'outdated', 'nora')
      expect(await waitingFor('nora')).not.toContain(said.id)
    })

    it('is taken back by whoever said it, and asks nobody once another takes its place or its yes is taken back', async () => {
      const mistake = await saidOver('Tür in Eiche')
      expect((await answer('timo', mistake, { answer: 'still_holds' })).answered[0].decision?.saidOver).toBeNull()
      const old = await saidOver('Dach in Kupfer')
      vi.mocked(keepAskedOf).mockClear()
      const zinc = await record('timo', { statement: 'Dach in Zink', decidedByUserId: 'me', replaces: [old.id] })
      expect(keepAskedOf).toHaveBeenCalledWith(expect.anything(), 'nora')
      expect(await seenBy('nora', old.id)).toMatchObject({ standing: 'replaced', saidOver: null, waitsForMe: false, may: { stillHolds: false } })
      expect(await waitingFor('nora')).not.toContain(old.id)
      await answer('timo', zinc, { answer: 'take_back' })
      expect(await seenBy('nora', old.id)).toMatchObject({ standing: 'confirmed', saidOver: null, waitsForMe: false })
      const hasty = await saidOver('Boden in Kork')
      expect((await answer('nora', hasty, { answer: 'take_back' })).answered[0].decision).toMatchObject({ standing: 'unconfirmed', saidOver: null })
    })

    it('is put to a lead once whoever confirmed it has left the project', async () => {
      ROLES.gast = 'project-editor'
      const held = await record('timo', { statement: 'Garage entfällt', decidedByUserId: 'gast', internal: true })
      await answer('gast', held, { answer: 'yes' })
      delete ROLES.gast
      const stands = await seenBy('timo', held.id)
      expect(stands.asksIfOver).toBe('Lena')
      await expect(seenBy('lena', held.id)).rejects.toMatchObject({ status: 404 })
      const words = await decisionChangeInWords(sessionOf('timo'), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [{ decisionId: held.id, revision: stands.revision, answer: 'says_over' }] } })
      expect(words).toContain('Lena is asked, and it goes on holding until they end it. It is internal, and Lena reads it for as long as they are asked.')
      const [{ decision }] = (await answer('timo', stands, { answer: 'says_over' })).answered
      expect(decision?.saidOver?.askedName).toBe('Lena')
      const forLena = await seenBy('lena', held.id)
      expect(forLena).toMatchObject({ waitsForMe: true, may: { outdate: true, stillHolds: true } })
      await expect(answer('lena', forLena, { answer: 'still_holds' })).resolves.toMatchObject({ answered: [{ decision: null }] })
    })

    it('says so in its file and before a yes outside', async () => {
      const said = await saidOver('Rinne in Kupfer', 'Diebstahl')
      const [file] = (await listDecisions(sessionOf('vera'), context.projectId, { limit: 10, asFiles: 'true', query: 'Rinne' })).decisions
      expect(file.file).toContain('status: holds\n')
      expect(file.file).toContain('said_to_be_over_by: "Timo"\nholds_until_answered_by: "Nora"\nsaid_to_be_over_because: "Diebstahl"')
      const words = (decision: DecisionView, given: Pick<DecisionAnswerRequest, 'answer' | 'note'>, userId: string) =>
        decisionChangeInWords(sessionOf(userId), 'project-decision-answer', { params: { id: context.projectId }, body: { answers: [{ decisionId: decision.id, revision: decision.revision, ...given }] } })
      expect(await words(said, { answer: 'still_holds' }, 'nora')).toContain('it still holds, though Timo said that it is over, because "Diebstahl".')
      const other = await record('nora', { statement: 'Rinne halbrund', decidedByUserId: 'me' })
      expect(await words(other, { answer: 'says_over', note: 'Kasten ist billiger' }, 'timo')).toContain('you say that it is over, because "Kasten ist billiger". Nora is asked, and it goes on holding until they end it.')
    })
  })

  describe('a decision and its exception', () => {
    const besideOf = async (userId: string, id: string) => (await seenBy(userId, id)).beside.map(({ decisionId }) => decisionId)

    it('name each other once the exception holds, and only while both do', async () => {
      const panels = await record('nora', { statement: 'Platten an der Fassade', decidedByUserId: 'me' })
      const forVera = await record('timo', { statement: 'Holzlatten im Hof', decidedByUserId: 'vera' })
      await expect(answer('vera', forVera, { answer: 'yes', beside: [panels.id] })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      const slats = await record('timo', { statement: 'Holzlatten im Erdgeschoß', decidedByUserId: 'nora' })
      const [{ decision }] = (await answer('nora', slats, { answer: 'yes', beside: [panels.id] })).answered
      expect(decision?.beside).toMatchObject([{ decisionId: panels.id, number: panels.number, statement: 'Platten an der Fassade', holds: true }])
      expect(await besideOf('timo', panels.id)).toEqual([slats.id])
      const [file] = (await listDecisions(sessionOf('timo'), context.projectId, { limit: 10, asFiles: 'true', query: 'Platten Fassade' })).decisions
      expect(file.file).toContain(`## Holds beside it, as a person said\n- No. ${slats.number} "Holzlatten im Erdgeschoß"`)
      await record('nora', { statement: 'Putz an der Fassade', decidedByUserId: 'me', replaces: [panels.id] })
      expect([await besideOf('timo', slats.id), await besideOf('timo', panels.id)]).toEqual([[], []])
    })

    it('can be said on recording or afterwards, and taken back, by whoever may say what it replaces', async () => {
      const rule = await record('nora', { statement: 'Fenster in Holz', decidedByUserId: 'me' })
      const other = await record('nora', { statement: 'Fenster dreifach verglast', decidedByUserId: 'me' })
      const waits = await record('timo', { statement: 'Fenster im Keller in Kunststoff', decidedByUserId: 'nora', beside: [rule.id] })
      expect([await besideOf('timo', waits.id), await besideOf('timo', rule.id)]).toEqual([[rule.id], []])
      const [{ decision }] = (await answer('nora', waits, { answer: 'yes' })).answered
      expect(await besideOf('timo', rule.id)).toEqual([waits.id])
      await expect(setReplaced(sessionOf('timo'), context.projectId, waits.id, { revision: decision!.revision, beside: [] })).rejects.toMatchObject(refusedWith('not-yours-to-correct'))
      const both = (await setReplaced(sessionOf('nora'), context.projectId, waits.id, { revision: decision!.revision, beside: [rule.id, other.id] })).decision
      expect(both.beside.map(({ decisionId }) => decisionId).sort()).toEqual([rule.id, other.id].sort())
      await setReplaced(sessionOf('nora'), context.projectId, waits.id, { revision: both.revision, beside: [other.id] })
      expect(await besideOf('nora', rule.id)).toEqual([])
      const { history } = await readDecision(sessionOf('timo'), context.projectId, waits.id)
      expect(history.slice(-2)).toMatchObject([{ act: 'beside_set', besideBefore: [{ decisionId: rule.id }] }, { act: 'beside_set', replacedBefore: [] }])
      expect(history.at(-1)!.besideBefore).toHaveLength(2)
    })

    it('are refused where one of them does not hold, and never tell of an internal one', async () => {
      const waits = await record('timo', { statement: 'Geländer in Glas', decidedByUserId: 'nora' })
      const own = await record('nora', { statement: 'Geländer in Stahl', decidedByUserId: 'me' })
      const secret = await record('nora', { statement: 'Geländer kostet höchstens 9.000', decidedByUserId: 'me', internal: true, beside: [own.id] })
      for (const id of [waits.id, own.id, randomUUID()]) {
        await expect(setReplaced(sessionOf('nora'), context.projectId, own.id, { revision: own.revision, beside: [id] })).rejects.toMatchObject(refusedWith('nothing-to-stand-beside'))
      }
      await expect(answer('nora', waits, { answer: 'someone_else', decidedByUserId: 'lena', beside: [own.id] })).rejects.toMatchObject(refusedWith('nothing-to-replace'))
      expect([await besideOf('nora', own.id), await besideOf('timo', own.id)]).toEqual([[secret.id], []])
    })
  })

  describe('an internal decision', () => {
    it('asks who reads it when its document is restricted, and keeps the document’s words to who opens it', async () => {
      state.readsFees.add('lena')
      const documentId = await context.newDocument({ name: 'Angebot Statik.pdf', folderId: FEES })
      const source = { quote: 'Pauschale 48.000', documentId }
      await expect(record('lena', { statement: 'Statik: Büro Nord', source })).rejects.toMatchObject(refusedWith('say-who-reads-it'))
      await expect(record('lena', { statement: 'Statik: Büro Nord', documentIds: [documentId] })).rejects.toMatchObject(refusedWith('say-who-reads-it'))
      const open = await record('lena', { statement: 'Statik: Büro Nord', source, internal: false })
      expect(open.sources).toMatchObject([{ quote: 'Pauschale 48.000', documentName: 'Angebot Statik.pdf', documentId, state: 'here' }])
      expect((await seenBy('timo', open.id)).sources).toMatchObject([{ quote: null, documentName: null, documentId: null, kind: null, state: 'no-access' }])
    })

    it('is read by the people it names, and neither listed, counted nor hinted at for anybody else, the lead included', async () => {
      const limit = await record('nora', { statement: 'Preisgrenze 1,2 Mio.', decidedByUserId: 'me', folder: 'Kosten', internal: true })
      for (const userId of ['timo', 'lena']) {
        const list = await listDecisions(sessionOf(userId), context.projectId, { limit: 200, asFiles: 'true' })
        expect(JSON.stringify(list)).not.toMatch(/Preisgrenze|Kosten/)
        await expect(seenBy(userId, limit.id)).rejects.toMatchObject({ status: 404 })
      }
      expect(await seenBy('nora', limit.id)).toMatchObject({ internal: true, readByNames: ['Nora'] })
    })

    it('that takes the place of an open one shows as replaced to everybody, without saying by what', async () => {
      const open = await record('timo', { statement: 'Lift in Glas', decidedByUserId: 'me' })
      const hidden = await record('lena', { statement: 'Lift entfällt, Kosten trägt das Büro', decidedByUserId: 'me', internal: true, replaces: [open.id] })
      expect(await seenBy('timo', open.id)).toMatchObject({ standing: 'replaced', replacedBy: [{ decisionId: null, number: null, statement: null, confirmed: true }] })
      expect((await seenBy('lena', open.id)).replacedBy).toMatchObject([{ number: hidden.number }])
    })
  })

  describe('what somebody without an account is said to have decided', () => {
    it('says that nothing shows it, until a document lies with it', async () => {
      const said = await record('lena', { statement: 'Keller entfällt', decidedByName: 'Bauherrin', source: { label: 'Telefonat' } })
      expect([said.standing, said.withoutProof]).toEqual(['confirmed', true])
      expect((await attach('lena', said, { documentIds: [await context.newDocument({ name: 'Mail Bauherrin.pdf' })] })).withoutProof).toBe(false)
      expect((await record('lena', { statement: 'Raster 1,25 m', decidedByUserId: 'me' })).withoutProof).toBe(false)
    })
  })
})
