/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/authz/projects', () => ({ requireProjectAccess: vi.fn() }))
vi.mock('@/lib/authz/folder-access', () => ({ getHiddenFolderIds: vi.fn(async () => []) }))
vi.mock('@/lib/upload-screening/quarantine-reviewers', () => ({
  shelfReaderFor: vi.fn(async () => ({ kind: 'member', userId: 'user_anna' })),
}))
vi.mock('@/lib/annotations/annotation-views', () => ({ directoryNames: vi.fn(async () => new Map()) }))
vi.mock('@/lib/documents/access', () => ({ getAccessibleDocument: vi.fn() }))
vi.mock('@/lib/conversations/repository', () => ({ findConversationInOrg: vi.fn(async () => null) }))
vi.mock('@/lib/db/tenant-context', () => ({
  withPlatformAccess: vi.fn((_why: string, fn: () => unknown) => fn()),
}))
vi.mock('./hand-off', () => ({ handOffRun: vi.fn() }))
vi.mock('@/lib/user-preferences/person-locale', () => ({ personLocale: vi.fn(async () => 'en') }))
vi.mock('./repository', () => ({
  closeOpenPoints: vi.fn(async () => 0),
  findPlanCheck: vi.fn(),
  findPlanCheckById: vi.fn(),
  findProjectAnnotations: vi.fn(async () => []),
  insertFindings: vi.fn(async () => ({ linked: [], elsewhere: [] })),
  insertPlanCheck: vi.fn(),
  listCheckDocuments: vi.fn(async () => []),
  listCheckFindings: vi.fn(async () => []),
  listCheckNotRaised: vi.fn(async () => []),
  listCheckPoints: vi.fn(async () => []),
  listPlanChecks: vi.fn(async () => []),
  moveCheck: vi.fn(),
  recordPointOutcomes: vi.fn(),
  updatePlannedCheck: vi.fn(),
}))

import type { AuthorizedSession } from '@/lib/auth/types'
import { runAsActingSession } from '@/lib/agent-api/acting-session'
import { getAccessibleDocument } from '@/lib/documents/access'
import { findConversationInOrg } from '@/lib/conversations/repository'
import type { Conversation } from '@/lib/db/schema/conversations'
import type { Document } from '@/lib/db/schema/documents'
import type { PlanCheckRow } from '@/lib/db/schema/plan-checks'
import {
  closeOpenPoints,
  findPlanCheck,
  findPlanCheckById,
  findProjectAnnotations,
  insertFindings,
  insertPlanCheck,
  listCheckDocuments,
  listCheckFindings,
  listCheckNotRaised,
  listCheckPoints,
  moveCheck,
  recordPointOutcomes,
  updatePlannedCheck,
  type CheckDocumentRecord,
  type CheckPointRecord,
} from './repository'
import type { HandOff } from './hand-off'
import { personLocale } from '@/lib/user-preferences/person-locale'
import {
  cancelPlanCheck,
  createPlanCheck,
  finishPlanCheck,
  getPlanCheck,
  linkPlanCheckFindings,
  recordPlanCheckOutcome,
  recordPlanCheckPoints,
  startPlanCheck,
  updatePlanCheck,
} from './service'

const ORG = 'org_1'
const PROJECT = '6f1c2a3e-1111-4c0d-9e8f-2a3b4c5d6e7f'
const CHECK = '22222222-2222-4222-8222-222222222222'
const DOC = '0b7e8f2a-2222-4d1e-8f9a-3b4c5d6e7f80'
const VERSION = '9a9a9a9a-2222-4d1e-8f9a-3b4c5d6e7f80'
const THREAD = 's_11111111_1111_4111_8111_111111111111'

const SESSION: AuthorizedSession = {
  userId: 'user_anna',
  email: 'anna@example.at',
  name: 'Anna Weber',
  accessToken: '',
  organizationId: ORG,
  organizationMembershipId: 'om_1',
  role: 'member',
  permissions: [],
  featureFlags: [],
}

const checkRow = (over: Partial<PlanCheckRow> = {}): PlanCheckRow => ({
  id: CHECK,
  organizationId: ORG,
  projectId: PROJECT,
  title: 'Floor plans against the room schedule',
  purpose: null,
  focus: null,
  status: 'planned',
  startedBy: 'user_anna',
  startedByKind: 'person',
  confirmedBy: null,
  conversationId: null,
  createdAt: new Date('2026-12-01T10:00:00Z'),
  startedAt: null,
  finishedAt: null,
  summary: null,
  ...over,
})

const point = (over: Partial<CheckPointRecord> = {}): CheckPointRecord => ({
  id: '33333333-3333-4333-8333-333333333333',
  position: 1,
  text: 'Room areas',
  outcome: 'planned',
  reason: null,
  ...over,
})

const fileRecord = (over: Partial<CheckDocumentRecord> = {}): CheckDocumentRecord => ({
  documentId: DOC,
  filename: 'Ground floor.pdf',
  displayName: null,
  versionId: VERSION,
  versionNumber: 2,
  publishedVersionId: VERSION,
  role: 'subject',
  pages: null,
  note: null,
  ...over,
})

const projectDocument = (over: Partial<Document> = {}) =>
  ({ id: DOC, scope: 'project', projectId: PROJECT, publishedVersionId: VERSION, ...over }) as Document

const asAgent = <T>(fn: () => Promise<T>) => runAsActingSession(SESSION, fn, 'agent')

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(findPlanCheck).mockResolvedValue(checkRow())
  vi.mocked(insertPlanCheck).mockImplementation(async (input) => checkRow({ startedByKind: input.startedByKind, conversationId: input.conversationId }))
  vi.mocked(getAccessibleDocument).mockResolvedValue(projectDocument())
})

describe('createPlanCheck', () => {
  const input = { title: 'Check', documents: [{ documentId: DOC, role: 'subject' as const }], points: ['Room areas'] }

  it('records a person’s plan as the person’s, at the current revision', async () => {
    const view = await createPlanCheck(SESSION, PROJECT, input)
    const written = vi.mocked(insertPlanCheck).mock.calls[0][0]
    expect(written.startedByKind).toBe('person')
    expect(written.documents).toEqual([{ documentId: DOC, versionId: VERSION, role: 'subject', pages: null, note: null }])
    expect(view.status).toBe('planned')
  })

  it('records the agent’s plan as the agent’s', async () => {
    await asAgent(() => createPlanCheck(SESSION, PROJECT, input))
    expect(vi.mocked(insertPlanCheck).mock.calls[0][0].startedByKind).toBe('agent')
  })

  it('refuses a file of another project', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(projectDocument({ projectId: 'another' }))
    await expect(createPlanCheck(SESSION, PROJECT, input)).rejects.toMatchObject({ status: 422 })
    expect(insertPlanCheck).not.toHaveBeenCalled()
  })

  it('refuses a file without a revision', async () => {
    vi.mocked(getAccessibleDocument).mockResolvedValue(projectDocument({ publishedVersionId: null }))
    await expect(createPlanCheck(SESSION, PROJECT, input)).rejects.toMatchObject({ status: 422 })
  })

  it('keeps the conversation only when it is the person’s own in this project', async () => {
    vi.mocked(findConversationInOrg).mockResolvedValue({ id: THREAD, projectId: PROJECT, createdBy: 'user_bert', deletedAt: null } as Conversation)
    await createPlanCheck(SESSION, PROJECT, { ...input, conversationId: THREAD })
    expect(vi.mocked(insertPlanCheck).mock.calls[0][0].conversationId).toBeNull()

    vi.mocked(findConversationInOrg).mockResolvedValue({ id: THREAD, projectId: PROJECT, createdBy: 'user_anna', deletedAt: null } as Conversation)
    await createPlanCheck(SESSION, PROJECT, { ...input, conversationId: THREAD })
    expect(vi.mocked(insertPlanCheck).mock.calls[1][0].conversationId).toBe(THREAD)
  })
})

describe('getPlanCheck', () => {
  it('counts progress, coverage and findings by group from the rows', async () => {
    vi.mocked(listCheckPoints).mockResolvedValue([
      point({ outcome: 'checked' }),
      point({ id: 'p2', position: 2, outcome: 'not_checked', reason: 'No areas in the schedule' }),
      point({ id: 'p3', position: 3 }),
    ])
    vi.mocked(listCheckDocuments).mockResolvedValue([fileRecord({ pages: [1, 2] })])
    vi.mocked(listCheckFindings).mockResolvedValue([
      { annotationId: 'a1', documentId: DOC, number: 1, page: 1, x: 0.25, y: 0.5, w: 0.125, h: 0.0625, points: null, kind: 'defect', finding: null, status: 'proposed', body: 'Area differs', setAsideReason: null, setAsideNote: null },
      { annotationId: 'a2', documentId: DOC, number: 2, page: 1, x: 0.5, y: 0.5, w: null, h: null, points: null, kind: 'question', finding: null, status: 'dismissed', body: 'Unclear', setAsideReason: null, setAsideNote: null },
      { annotationId: 'a3', documentId: DOC, number: 3, page: 2, x: 0.5, y: 0.5, w: null, h: null, points: null, kind: 'hint', finding: 'met', status: 'proposed', body: 'Door width holds', setAsideReason: null, setAsideNote: null },
      { annotationId: 'a4', documentId: DOC, number: 4, page: 2, x: 0.5, y: 0.5, w: null, h: null, points: null, kind: 'defect', finding: 'deviation', status: 'dismissed', body: 'Wardrobe', setAsideReason: 'agreed_with_client', setAsideNote: 'Built in' },
    ])
    vi.mocked(listCheckNotRaised).mockResolvedValue([
      { annotationId: 'a0', documentId: DOC, number: 9, page: 1, body: 'Shaft', reason: 'not_relevant', note: null, closedBy: 'user_anna', closedAt: new Date('2026-11-18T14:00:00Z') },
    ])
    const view = await getPlanCheck(SESSION, PROJECT, CHECK)
    expect(view.progress).toEqual({ done: 2, total: 3 })
    expect(view.coverage).toEqual({ checked: 1, notChecked: 1, undecidable: 0, open: 1 })
    expect(view.counts.byGroup.deviation).toBe(1)
    expect(view.counts.byGroup.undecidable).toBe(1)
    expect(view.counts.byGroup.met).toBe(1)
    expect(view.counts).toMatchObject({ proposed: 2, discarded: 1, taken: 0, setAside: 1 })
    expect(view.findingList.find((finding) => finding.annotationId === 'a1')?.region).toEqual([0.25, 0.5, 0.125, 0.0625])
    expect(view.findingList.find((finding) => finding.annotationId === 'a2')?.region).toEqual([0.46, 0.46, 0.08, 0.08])
    expect(view.findingList.find((finding) => finding.annotationId === 'a4')?.setAside).toEqual({ reason: 'agreed_with_client', note: 'Built in' })
    expect(view.notRaised).toEqual([
      expect.objectContaining({ annotationId: 'a0', reason: 'not_relevant', setAsideBy: 'user_anna', setAsideAt: '2026-11-18T14:00:00.000Z' }),
    ])
    expect(view.effort.pages).toBe(2)
    expect(view.documents[0]).toMatchObject({ name: 'Ground floor.pdf', isCurrentVersion: true })
  })
})

describe('updatePlanCheck', () => {
  it('refuses a check that has started', async () => {
    vi.mocked(findPlanCheck).mockResolvedValue(checkRow({ status: 'running' }))
    await expect(updatePlanCheck(SESSION, PROJECT, CHECK, { points: ['x'] })).rejects.toMatchObject({ status: 409 })
    expect(updatePlannedCheck).not.toHaveBeenCalled()
  })

  it('refuses when it started between the read and the write', async () => {
    vi.mocked(updatePlannedCheck).mockResolvedValue(null)
    await expect(updatePlanCheck(SESSION, PROJECT, CHECK, { title: 'x' })).rejects.toMatchObject({ status: 409 })
  })
})

describe('startPlanCheck', () => {
  const started: HandOff = async (request) => {
    const claimed = await request.claim(THREAD)
    return claimed ? { kind: 'started', check: claimed } : { kind: 'taken' }
  }

  beforeEach(() => {
    vi.mocked(listCheckPoints).mockResolvedValue([point()])
    vi.mocked(listCheckDocuments).mockResolvedValue([fileRecord()])
    vi.mocked(moveCheck).mockResolvedValue(checkRow({ status: 'running', confirmedBy: 'user_anna', conversationId: THREAD }))
  })

  it('starts on the person’s own click and records who confirmed it', async () => {
    const view = await startPlanCheck(SESSION, PROJECT, CHECK, started)
    expect(moveCheck).toHaveBeenCalledWith(ORG, CHECK, ['planned'], { to: 'running', confirmedBy: 'user_anna', conversationId: THREAD })
    expect(view.status).toBe('running')
  })

  it('asks the run to write in the person’s language, whatever the plans print', async () => {
    vi.mocked(personLocale).mockResolvedValueOnce('de')
    let message = ''
    await startPlanCheck(SESSION, PROJECT, CHECK, async (request) => {
      message = request.message
      return started(request)
    })
    expect(personLocale).toHaveBeenCalledWith(SESSION)
    expect(message).toContain('Write everything you write for the person in German')
  })

  it('refuses the agent’s own word: only the person starts a check', async () => {
    await expect(asAgent(() => startPlanCheck(SESSION, PROJECT, CHECK, started))).rejects.toMatchObject({
      status: 403,
      code: 'PERSON_DECISION_REQUIRED',
    })
    expect(moveCheck).not.toHaveBeenCalled()
  })

  it('starts on a proposal the person accepted', async () => {
    const view = await runAsActingSession(SESSION, () => startPlanCheck(SESSION, PROJECT, CHECK, started), 'agent', {
      proposalId: 'p_1',
    })
    expect(view.status).toBe('running')
  })

  it('refuses a check without a check point', async () => {
    vi.mocked(listCheckPoints).mockResolvedValue([])
    await expect(startPlanCheck(SESSION, PROJECT, CHECK, started)).rejects.toMatchObject({ status: 422 })
  })

  it('refuses a check that is no longer planned', async () => {
    vi.mocked(findPlanCheck).mockResolvedValue(checkRow({ status: 'done' }))
    await expect(startPlanCheck(SESSION, PROJECT, CHECK, started)).rejects.toMatchObject({ status: 409 })
  })

  it('answers 409 when another start won the race', async () => {
    vi.mocked(moveCheck).mockResolvedValue(null)
    await expect(startPlanCheck(SESSION, PROJECT, CHECK, started)).rejects.toMatchObject({ status: 409 })
  })

  it('answers 503 when the agent cannot be reached, and 429 on a spent budget', async () => {
    await expect(
      startPlanCheck(SESSION, PROJECT, CHECK, async () => ({ kind: 'failed', reason: 'down', budget: false }))
    ).rejects.toMatchObject({ status: 503 })
    await expect(
      startPlanCheck(SESSION, PROJECT, CHECK, async () => ({ kind: 'failed', reason: 'spent', budget: true }))
    ).rejects.toMatchObject({ status: 429 })
  })
})

describe('recording the run', () => {
  it('refuses outcomes on a check that does not run', async () => {
    vi.mocked(recordPointOutcomes).mockResolvedValue({ running: false, unknown: [] })
    await expect(
      recordPlanCheckPoints(SESSION, PROJECT, CHECK, { points: [{ pointId: 'p1', outcome: 'checked' }] })
    ).rejects.toMatchObject({ status: 409 })
  })

  it('names a point id the check does not have', async () => {
    vi.mocked(recordPointOutcomes).mockResolvedValue({ running: true, unknown: ['p9'] })
    await expect(
      recordPlanCheckPoints(SESSION, PROJECT, CHECK, { points: [{ pointId: 'p9', outcome: 'checked' }] })
    ).rejects.toMatchObject({ status: 422 })
  })

  it('links only annotations of this project, and says why the others were not', async () => {
    vi.mocked(findPlanCheck).mockResolvedValue(checkRow({ status: 'running' }))
    vi.mocked(findProjectAnnotations).mockResolvedValue([
      { id: 'a1', documentId: DOC },
      { id: 'a2', documentId: DOC },
    ])
    vi.mocked(insertFindings).mockResolvedValue({ linked: ['a1'], elsewhere: ['a2'] })
    const result = await linkPlanCheckFindings(SESSION, PROJECT, CHECK, ['a1', 'a2', 'a3', 'a1'])
    expect(insertFindings).toHaveBeenCalledWith(ORG, CHECK, ['a1', 'a2'])
    expect(result.linked).toEqual(['a1'])
    expect(result.refused.map((entry) => entry.annotationId)).toEqual(['a3', 'a2'])
  })

  it('refuses findings on a planned check', async () => {
    await expect(linkPlanCheckFindings(SESSION, PROJECT, CHECK, ['a1'])).rejects.toMatchObject({ status: 409 })
  })

  it('finishes a running check, closing what was not reached', async () => {
    vi.mocked(findPlanCheck).mockResolvedValue(checkRow({ status: 'running' }))
    vi.mocked(moveCheck).mockResolvedValue(checkRow({ status: 'done', summary: 'Two deviations.' }))
    await finishPlanCheck(SESSION, PROJECT, CHECK, 'Two deviations.')
    expect(closeOpenPoints).toHaveBeenCalledWith(ORG, CHECK, 'run_ended')
    expect(moveCheck).toHaveBeenCalledWith(ORG, CHECK, ['running'], { to: 'done', summary: 'Two deviations.' })
  })

  it('does not touch the points of a check that is not running', async () => {
    await expect(finishPlanCheck(SESSION, PROJECT, CHECK, 'x')).rejects.toMatchObject({ status: 409 })
    expect(closeOpenPoints).not.toHaveBeenCalled()
  })

  it('cancels a planned or running check and keeps the reason', async () => {
    vi.mocked(moveCheck).mockResolvedValue(checkRow({ status: 'cancelled', summary: 'Wrong files' }))
    await cancelPlanCheck(SESSION, PROJECT, CHECK, 'Wrong files')
    expect(moveCheck).toHaveBeenCalledWith(ORG, CHECK, ['planned', 'running'], { to: 'cancelled', summary: 'Wrong files' })
  })
})

describe('recordPlanCheckOutcome', () => {
  const request = { conversationId: THREAD, turnId: CHECK, outcome: 'answered' as const }

  it('closes a check its run left running', async () => {
    vi.mocked(findPlanCheckById).mockResolvedValue(checkRow({ status: 'running', conversationId: THREAD }))
    vi.mocked(moveCheck).mockResolvedValue(checkRow({ status: 'done' }))
    expect(await recordPlanCheckOutcome(request)).toBe(true)
    expect(closeOpenPoints).toHaveBeenCalledWith(ORG, CHECK, 'run_ended')
  })

  it('says a stopped run was stopped', async () => {
    vi.mocked(findPlanCheckById).mockResolvedValue(checkRow({ status: 'running', conversationId: THREAD }))
    vi.mocked(moveCheck).mockResolvedValue(checkRow({ status: 'done' }))
    await recordPlanCheckOutcome({ ...request, outcome: 'stopped' })
    expect(closeOpenPoints).toHaveBeenCalledWith(ORG, CHECK, 'run_stopped')
  })

  it('leaves a finished check, and a turn of another conversation, alone', async () => {
    vi.mocked(findPlanCheckById).mockResolvedValue(checkRow({ status: 'done', conversationId: THREAD }))
    expect(await recordPlanCheckOutcome(request)).toBe(false)
    vi.mocked(findPlanCheckById).mockResolvedValue(checkRow({ status: 'running', conversationId: 's_other' }))
    expect(await recordPlanCheckOutcome(request)).toBe(false)
    expect(closeOpenPoints).not.toHaveBeenCalled()
  })
})
