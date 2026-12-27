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
  getIntakeView: vi.fn(),
  startIntakeRun: vi.fn(),
  applyIntakeDecisions: vi.fn(),
  applyBuildingOperation: vi.fn(),
  completeIntake: vi.fn(),
  saveSetupStep: vi.fn(),
}))
vi.mock('@/lib/project-intake/proposal-service', () => ({ decideProposal: vi.fn() }))

import { ConflictError, NotFoundError } from '@/lib/api/errors'
import { RequestError } from '@/lib/api/json-client'
import { createProjectIntakeClient } from '@/lib/project-intake/client'
import {
  applyBuildingOperation,
  applyIntakeDecisions,
  completeIntake,
  getIntakeView,
  saveSetupStep,
  startIntakeRun,
} from '@/lib/project-intake/service'
import { decideProposal } from '@/lib/project-intake/proposal-service'
import type { IntakeView } from '@/lib/project-intake/types'
import { GET, POST as start } from './route'
import { POST as decide } from './decisions/route'
import { POST as changeBuilding } from './buildings/route'
import { POST as complete } from './complete/route'
import { PUT as saveStep } from './step/route'

type Handler = (request: Request, context?: { params?: Promise<Record<string, string>> }) => Promise<Response>

const ROUTES: Array<{ pattern: RegExp; method: string; handler: Handler }> = [
  { pattern: /^\/api\/projects\/([^/]+)\/intake$/, method: 'GET', handler: GET },
  { pattern: /^\/api\/projects\/([^/]+)\/intake$/, method: 'POST', handler: start },
  { pattern: /^\/api\/projects\/([^/]+)\/intake\/decisions$/, method: 'POST', handler: decide },
  { pattern: /^\/api\/projects\/([^/]+)\/intake\/buildings$/, method: 'POST', handler: changeBuilding },
  { pattern: /^\/api\/projects\/([^/]+)\/intake\/complete$/, method: 'POST', handler: complete },
  { pattern: /^\/api\/projects\/([^/]+)\/intake\/step$/, method: 'PUT', handler: saveStep },
]

const run = async (path: string, init?: RequestInit) => {
  const url = new URL(path, 'https://grid.test')
  const method = init?.method ?? 'GET'
  const route = ROUTES.find((entry) => entry.pattern.test(url.pathname) && entry.method === method)
  if (!route) throw new Error(`no route for ${method} ${url.pathname}`)
  const matched = route.pattern.exec(url.pathname) as RegExpExecArray
  return route.handler(new Request(url, init), { params: Promise.resolve({ id: decodeURIComponent(matched[1]) }) })
}

const client = createProjectIntakeClient(run)

const PROJECT = '6f1c2d3e-4a5b-4c6d-8e7f-9a0b1c2d3e4f'

const VIEW: IntakeView = {
  projectId: PROJECT,
  status: 'ready',
  mode: 'active',
  description: 'Wohnhausanlage',
  location: null,
  closing: null,
  counts: { documentsRead: 2, unreadDocuments: 0, suggested: 1, contradictions: 0, decisiveOpen: 1 },
  readingStartedAt: '2026-10-14T09:00:00.000Z',
  readingFinishedAt: '2026-10-14T09:04:00.000Z',
  summary: 'Zwei Pläne gelesen.',
  contradictions: [],
  openQuestions: [],
  questions: [
    {
      key: 'escape_level_m@bldg1',
      baseKey: 'escape_level_m',
      buildingId: 'bldg1',
      label: 'Fluchtniveau (Zielzustand)',
      type: 'number_tri',
      unit: 'm',
      foundIn: ['Schnitt'],
      decisive: true,
      state: 'open',
    },
  ],
  groups: [
    {
      stage: 'C',
      title: 'Bauwerk',
      items: [
        {
          key: 'building_type@bldg1',
          baseKey: 'building_type',
          buildingId: 'bldg1',
          label: 'Bauwerkstyp',
          value: 'building',
          display: 'Gebäude',
          state: 'suggested',
          evidence: [{ kind: 'document', fileName: 'Einreichplan.pdf', page: 2, quote: 'Wohngebäude' }],
          alternatives: [],
          decisive: false,
        },
      ],
    },
  ],
  derivations: [],
  buildings: [{ id: 'bldg1', name: 'Bauwerk 1' }],
  proposedBuildings: [],
  canDecide: true,
  canComplete: true,
  readingProgress: {
    documentsOpened: 0,
    documentsTotal: 0,
    site: { federalState: null, municipality: null, address: null, source: null, confirmed: false },
  },
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getIntakeView).mockResolvedValue(VIEW)
  vi.mocked(startIntakeRun).mockResolvedValue({ ...VIEW, status: 'reading' })
  vi.mocked(applyIntakeDecisions).mockResolvedValue({ results: [{ key: 'building_type@bldg1', ok: true }], intake: VIEW })
  vi.mocked(completeIntake).mockResolvedValue({ ...VIEW, status: 'completed', canComplete: false })
})

describe('GET /api/projects/[id]/intake', () => {
  it('answers the review as the client parses it, for the caller', async () => {
    expect(await client.get(PROJECT)).toEqual(VIEW)
    expect(getIntakeView).toHaveBeenCalledWith(SESSION, PROJECT)
  })

  it('passes a 404 through as a typed error', async () => {
    vi.mocked(getIntakeView).mockRejectedValue(new NotFoundError())
    await expect(client.get(PROJECT)).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
  })
})

describe('POST /api/projects/[id]/intake', () => {
  it('carries the refusal’s reason to the client', async () => {
    vi.mocked(startIntakeRun).mockRejectedValue(new ConflictError('closed', { reason: 'project-closed' }))
    const refused = client.start(PROJECT, { scope: 'new' })
    await expect(refused).rejects.toBeInstanceOf(RequestError)
    await expect(refused).rejects.toMatchObject({ status: 409, code: 'CONFLICT', reason: 'project-closed' })
  })
})

describe('POST /api/projects/[id]/intake/buildings', () => {
  beforeEach(() => {
    vi.mocked(applyBuildingOperation).mockResolvedValue({ buildingId: 'bldg2', intake: VIEW })
  })

  it('applies one building operation and answers the building and the review after it', async () => {
    expect(await client.changeBuilding(PROJECT, { action: 'add' })).toEqual({ buildingId: 'bldg2', intake: VIEW })
    expect(applyBuildingOperation).toHaveBeenCalledWith(SESSION, PROJECT, { action: 'add' })

    await client.changeBuilding(PROJECT, { action: 'rename', buildingId: 'bldg2', name: '  Turm B ' })
    expect(applyBuildingOperation).toHaveBeenLastCalledWith(SESSION, PROJECT, {
      action: 'rename',
      buildingId: 'bldg2',
      name: 'Turm B',
    })
  })

  it('refuses a name that is empty, a building id of another shape and an unknown action', async () => {
    const send = (operation: unknown) =>
      run(`/api/projects/${PROJECT}/intake/buildings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ operation }),
      })
    expect((await send({ action: 'rename', buildingId: 'bldg2', name: '   ' })).status).toBe(400)
    expect((await send({ action: 'remove', buildingId: 'storeys_above_ground' })).status).toBe(400)
    expect((await send({ action: 'merge', buildingId: 'bldg2' })).status).toBe(400)
    expect((await send({ action: 'confirm', proposalId: 'bldg2' })).status).toBe(400)
    expect(applyBuildingOperation).not.toHaveBeenCalled()
    expect(decideProposal).not.toHaveBeenCalled()
  })

  it('hands a decision on a proposed building to the proposals, never to the building operations', async () => {
    const proposalId = 'proposal-0b7c8f5e-1d1e-4c39-9d2c-3f0f6c1a2b3c'
    vi.mocked(decideProposal).mockResolvedValue({ buildingId: null, intake: VIEW })

    expect(await client.changeBuilding(PROJECT, { action: 'dismiss', proposalId })).toEqual({ buildingId: null, intake: VIEW })
    expect(decideProposal).toHaveBeenCalledWith(SESSION, PROJECT, { action: 'dismiss', proposalId })
    expect(applyBuildingOperation).not.toHaveBeenCalled()
  })

  it('carries the refusal to remove the last building to the client', async () => {
    vi.mocked(applyBuildingOperation).mockRejectedValue(new ConflictError('last', { reason: 'last-building' }))
    await expect(client.changeBuilding(PROJECT, { action: 'remove', buildingId: 'bldg1' })).rejects.toMatchObject({
      status: 409,
      reason: 'last-building',
    })
  })
})

describe('PUT /api/projects/[id]/intake/step', () => {
  it('saves the step the setup is on, for the project', async () => {
    vi.mocked(saveSetupStep).mockResolvedValue({ step: 'questions' })
    expect(await client.saveStep(PROJECT, 'questions')).toBe('questions')
    expect(saveSetupStep).toHaveBeenCalledWith(SESSION, PROJECT, 'questions')
  })

  it('refuses a step the setup does not have', async () => {
    const response = await run(`/api/projects/${PROJECT}/intake/step`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ step: 'documents' }),
    })
    expect(response.status).toBe(400)
    expect(saveSetupStep).not.toHaveBeenCalled()
  })
})
