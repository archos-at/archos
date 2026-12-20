/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const SESSION = vi.hoisted(() => ({
  userId: 'user_1',
  organizationId: 'org_1',
  organizationMembershipId: 'om_1',
  email: 'anna@example.test',
  name: 'Anna Berger',
  role: 'member',
  permissions: [] as string[],
}))

vi.mock('@/lib/auth/require-auth', () => ({ requireAuthorizedSession: vi.fn(async () => SESSION) }))
vi.mock('@/lib/project-intake/service', () => ({
  intakeNeeds: vi.fn(),
  recordIntakeValues: vi.fn(),
  withdrawIntakeValues: vi.fn(),
}))
vi.mock('@/lib/project-intake/proposal-service', () => ({ proposeIntakeBuilding: vi.fn() }))

import { ConflictError } from '@/lib/api/errors'
import { proposeIntakeBuilding } from '@/lib/project-intake/proposal-service'
import { intakeNeeds, recordIntakeValues, withdrawIntakeValues } from '@/lib/project-intake/service'
import type { InternalIntakeNeedsResponse } from '@/lib/project-intake/types'
import { GET as needs } from './needs/route'
import { POST as propose } from './propose/route'
import { POST as record } from './record/route'
import { POST as withdraw } from './withdraw/route'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>

const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'
const JOB = 'intake-job-1'

const RECORD = {
  jobId: JOB,
  values: [
    {
      key: 'building_type@bldg1',
      value: 'building',
      evidence: { fileName: 'Einreichplan.pdf', page: 2, quote: 'Wohngebäude' },
    },
  ],
}

const PROPOSAL = {
  jobId: JOB,
  name: 'Haus B',
  evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus' },
  values: [
    { key: 'storeys_above_ground', value: 3, evidence: { fileName: 'Baubeschreibung.pdf', page: 1, quote: 'Haus B – Hofhaus: 3 Obergeschoße' } },
  ],
}

const NEEDS_BODY: InternalIntakeNeedsResponse = {
  needs: [],
  unreadFiles: ['Einreichplan.pdf'],
  description: null,
  location: null,
  mode: 'active',
  previousSummary: null,
}

const call = (handler: Handler, path: string, init?: RequestInit) =>
  handler(new Request(new URL(path, 'https://grid.test'), init), {
    params: Promise.resolve({ id: PROJECT }),
  })

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(intakeNeeds).mockResolvedValue(NEEDS_BODY)
  vi.mocked(recordIntakeValues).mockResolvedValue({
    results: [{ key: 'building_type@bldg1', outcome: 'suggested' }],
    opened: [],
  })
  vi.mocked(withdrawIntakeValues).mockResolvedValue({ results: [{ key: 'project_phase', outcome: 'withdrawn' }] })
})

describe('GET /api/projects/[id]/intake/reading/needs', () => {
  it('answers the needs of the reading the query names, for the caller', async () => {
    const response = await call(needs, `/api/projects/${PROJECT}/intake/reading/needs?jobId=${JOB}`)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(NEEDS_BODY)
    expect(intakeNeeds).toHaveBeenCalledWith(SESSION, PROJECT, JOB)
  })

  it('refuses a query without a jobId', async () => {
    const response = await call(needs, `/api/projects/${PROJECT}/intake/reading/needs`)
    expect(response.status).toBe(400)
    expect(intakeNeeds).not.toHaveBeenCalled()
  })

  it('answers a stale reading as a 409 with its reason', async () => {
    vi.mocked(intakeNeeds).mockRejectedValue(new ConflictError('stale', { reason: 'stale-reading' }))
    const response = await call(needs, `/api/projects/${PROJECT}/intake/reading/needs?jobId=${JOB}`)
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'CONFLICT', details: { reason: 'stale-reading' } })
  })
})

describe('POST /api/projects/[id]/intake/reading/record', () => {
  it('records the values of the reading the body names', async () => {
    const response = await call(record, `/api/projects/${PROJECT}/intake/reading/record`, json(RECORD))
    expect(response.status).toBe(200)
    expect(recordIntakeValues).toHaveBeenCalledWith(SESSION, PROJECT, JOB, RECORD.values)
  })

  it('refuses more values than one call takes', async () => {
    const values = Array.from({ length: 21 }, () => RECORD.values[0])
    expect((await call(record, `/api/projects/${PROJECT}/intake/reading/record`, json({ jobId: JOB, values }))).status).toBe(400)
    expect(recordIntakeValues).not.toHaveBeenCalled()
  })

  it('refuses a record without values, and a body that names a project', async () => {
    expect((await call(record, `/api/projects/${PROJECT}/intake/reading/record`, json({ jobId: JOB, values: [] }))).status).toBe(400)
    expect((await call(record, `/api/projects/${PROJECT}/intake/reading/record`, json({ ...RECORD, projectId: 'other' }))).status).toBe(400)
    expect(recordIntakeValues).not.toHaveBeenCalled()
  })

  it('answers a stale reading as a 409', async () => {
    vi.mocked(recordIntakeValues).mockRejectedValue(new ConflictError('stale', { reason: 'stale-reading' }))
    const response = await call(record, `/api/projects/${PROJECT}/intake/reading/record`, json(RECORD))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ details: { reason: 'stale-reading' } })
  })
})

describe('POST /api/projects/[id]/intake/reading/withdraw', () => {
  it('withdraws the keys of the reading the body names', async () => {
    const response = await call(withdraw, `/api/projects/${PROJECT}/intake/reading/withdraw`, json({ jobId: JOB, keys: ['project_phase'] }))
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ results: [{ key: 'project_phase', outcome: 'withdrawn' }] })
    expect(withdrawIntakeValues).toHaveBeenCalledWith(SESSION, PROJECT, JOB, ['project_phase'])
  })

  it('refuses a withdraw without keys', async () => {
    expect((await call(withdraw, `/api/projects/${PROJECT}/intake/reading/withdraw`, json({ jobId: JOB, keys: [] }))).status).toBe(400)
    expect(withdrawIntakeValues).not.toHaveBeenCalled()
  })
})

describe('POST /api/projects/[id]/intake/reading/propose', () => {
  it('proposes the building the body names, with the values held for it', async () => {
    vi.mocked(proposeIntakeBuilding).mockResolvedValue({
      outcome: 'proposed',
      proposalId: 'proposal-1',
      buildingId: null,
      values: [{ key: 'storeys_above_ground', outcome: 'held' }],
    })
    const response = await call(propose, `/api/projects/${PROJECT}/intake/reading/propose`, json(PROPOSAL))
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ outcome: 'proposed', proposalId: 'proposal-1' })
    expect(proposeIntakeBuilding).toHaveBeenCalledWith(SESSION, PROJECT, JOB, {
      name: PROPOSAL.name,
      evidence: PROPOSAL.evidence,
      values: PROPOSAL.values,
    })
  })

  it('refuses a proposal without a name, and a body that names a project', async () => {
    expect((await call(propose, `/api/projects/${PROJECT}/intake/reading/propose`, json({ ...PROPOSAL, name: ' ' }))).status).toBe(400)
    expect((await call(propose, `/api/projects/${PROJECT}/intake/reading/propose`, json({ ...PROPOSAL, projectId: 'other' }))).status).toBe(400)
    expect(proposeIntakeBuilding).not.toHaveBeenCalled()
  })
})
