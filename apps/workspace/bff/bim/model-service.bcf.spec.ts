/**
 * @vitest-environment node
 *
 * Resolving WHICH model an export is about.
 *
 * The archive itself is covered in `bcf.spec.ts`. What is dangerous here is
 * everything before the first byte is written: exporting the wrong revision
 * produces a file that is internally consistent, opens cleanly in ArchiCAD,
 * and describes a building that is not the one on screen. Nothing downstream
 * can catch that, so it has to be caught here.
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BimModelHeader } from './repository'

vi.mock('@/lib/authz/feature-flags', () => ({
  FEATURE_FLAGS: { ifcModels: 'ifc-models' },
  isFeatureEnabled: vi.fn().mockReturnValue(true),
  isIfcModelsEnabled: vi.fn().mockReturnValue(true),
}))

vi.mock('@/lib/authz/projects', () => ({
  requireProjectAccess: vi.fn().mockResolvedValue({ role: 'project-admin' }),
}))

vi.mock('@/lib/projects/repository', () => ({
  findProjectInOrg: vi.fn().mockResolvedValue({ id: 'proj-1', name: 'Wohnhaus Grüngasse' }),
}))

vi.mock('@/lib/documents/repository', async () => {
  const { makeDocument } = await import('@/test-utils/db-fixtures')
  return {
    findDocumentInOrg: vi
      .fn()
      .mockResolvedValue(makeDocument({ id: 'doc-1', projectId: 'proj-1', fileId: 'file-1' })),
  }
})

vi.mock('@/lib/base-knowledge/context/service', async () => {
  const { settledContext } = await import('./rule-basis.fixtures')
  return { contextForPage: vi.fn().mockResolvedValue(settledContext()) }
})

vi.mock('@/lib/base-knowledge/store/rulesets', () => ({ readRequirementsInForce: vi.fn().mockResolvedValue({ rulesets: [], unreadable: [], truncated: false }) }))

vi.mock('@/lib/sharing/directory', () => ({ resolvePeople: vi.fn().mockResolvedValue(new Map()) }))

vi.mock('@/lib/authz/folder-access', async () => (await import('@/test-utils/folder-access')).openFolderAccessModule())
vi.mock('./repository', () => ({
  listBimModels: vi.fn(),
  findBimModelById: vi.fn(),
  findBimModelByDocument: vi.fn(),
  listBimCheckConfirmations: vi.fn().mockResolvedValue([]),
  upsertBimCheckConfirmation: vi.fn(),
  deleteBimCheckConfirmation: vi.fn(),
}))

vi.mock('./query', () => ({
  runBimQuery: vi.fn().mockResolvedValue({
    compliance: [
      {
        ruleId: 'oib2-fire-resistance-load-bearing',
        richtlinie: 'OIB 2',
        clause: '3.1',
        titleDe: 'Feuerwiderstand tragender Bauteile',
        thresholdDe: 'Mindestens REI 60',
        applicable: true,
        passed: 0,
        failed: 0,
        undecidable: 1,
        failures: [],
        unknowns: [
          {
            globalId: 'wall-1',
            name: 'Aussenwand',
            storeyName: 'EG',
            status: 'undecidable',
            reading: 'kein FireRating veröffentlicht',
          },
        ],
        truncated: false,
        missing: [{ path: 'Pset_WallCommon.FireRating', elements: 1 }],
      },
    ],
  }),
}))

const captureServer = vi.fn()
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: (...args: unknown[]) => captureServer(...args) }))

import {
  confirmAccessibleCheck,
  exportAccessibleComplianceBcf,
  listAccessibleCheckConfirmations,
  withdrawAccessibleCheck,
} from './model-service'
import { resolvePeople } from '@/lib/sharing/directory'
import {
  listBimModels,
  findBimModelById,
  listBimCheckConfirmations,
  upsertBimCheckConfirmation,
  deleteBimCheckConfirmation,
} from './repository'
import { runBimQuery } from './query'
import { contextForPage } from '@/lib/base-knowledge/context/service'
import { contextAt } from './rule-basis.fixtures'
import { readZipEntries } from '@/test-utils/read-zip'

const SESSION = {
  userId: 'user-1',
  email: 'planer@example.at',
  name: null,
  accessToken: 't',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'admin',
  permissions: [],
  featureFlags: ['ifc-models'],
}

function model(overrides: Partial<BimModelHeader> & Pick<BimModelHeader, 'id' | 'filename'>): BimModelHeader {
  return {
    documentId: `doc-${overrides.id}`,
    displayName: null,
    projectId: 'proj-1',
    status: 'ready',
    schemaVersion: 'IFC4',
    elementCount: 1,
    errorMessage: null,
    summary: null,
    searchKeysIndexed: true,
    extractedAt: null,
    newerVersion: null,
    arrivedAt: new Date('2026-05-04T09:30:15.400Z'),
    updatedAt: new Date('2026-05-04T09:30:15.400Z'),
    ...overrides,
  }
}

const run = (input: Parameters<typeof exportAccessibleComplianceBcf>[2]) =>
  exportAccessibleComplianceBcf(SESSION, 'proj-1', input)

const byName = (modelName: string) => run({ modelId: null, modelName, buildingClass: 4, mainUse: null })

const FIRE_PLANNER = { userId: 'user-2', email: 'brandschutz@example.at', name: 'Anna Berger', profilePictureUrl: null }

const CONFIRMATION = {
  ruleId: 'oib2-fire-resistance-load-bearing',
  modelId: 'm-3',
  confirmedBy: 'user-2',
  note: null,
  confirmedAt: new Date('2026-05-05T08:00:00.000Z'),
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(resolvePeople).mockResolvedValue(new Map())
})

describe('listAccessibleCheckConfirmations', () => {
  it('names the person who confirmed, and leaves one who left without a name', async () => {
    vi.mocked(listBimCheckConfirmations).mockResolvedValue([CONFIRMATION, { ...CONFIRMATION, confirmedBy: 'user-gone' }])
    vi.mocked(resolvePeople).mockResolvedValue(new Map([['user-2', FIRE_PLANNER]]))

    const listed = await listAccessibleCheckConfirmations(SESSION, 'proj-1')

    expect(resolvePeople).toHaveBeenCalledWith('org-1', ['user-2', 'user-gone'])
    expect(listed.map((entry) => entry.confirmedByName)).toEqual(['Anna Berger', null])
  })
})

describe('exportAccessibleComplianceBcf', () => {

  it('prefers an exact file-name match over a substring one', async () => {
    vi.mocked(listBimModels).mockResolvedValue([
      model({ id: 'm-dup', filename: 'Haus-A_V3 (1).ifc' }),
      model({ id: 'm-real', filename: 'Haus-A_V3.ifc' }),
    ])

    const bcf = await byName('Haus-A_V3.ifc')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('<Filename>Haus-A_V3.ifc</Filename>')
  })

  it('runs the catalogue against the resolved model, with the facts it was given', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])

    await run({ modelId: null, modelName: 'Haus-A_V3.ifc', buildingClass: 4, mainUse: 'residential' })

    expect(runBimQuery).toHaveBeenCalledWith(
      { op: 'compliance', buildingClass: 4, mainUse: 'residential' },
      { modelId: 'm-3', organizationId: 'org-1' }
    )
  })

  it('sends model_check_exported with the format and the topic count, no names', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])

    await byName('Haus-A_V3.ifc')

    expect(captureServer).toHaveBeenCalledWith({
      event: 'model_check_exported',
      distinctId: 'user-1',
      organizationId: 'org-1',
      properties: { format: 'bcf', topics: 1 },
    })
    expect(JSON.stringify(captureServer.mock.calls)).not.toContain('Haus-A')
  })

  it('matches case-insensitively, because a file name is not a key', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-1', filename: 'Haus-A_V3.ifc' })])

    await expect(byName('haus-a_v3.ifc')).resolves.toMatchObject({ topics: 1 })
  })

  it('takes the newest when only a substring matches', async () => {
    vi.mocked(listBimModels).mockResolvedValue([
      model({ id: 'm-4', filename: 'Haus-A_V4.ifc' }),
      model({ id: 'm-3', filename: 'Haus-A_V3.ifc' }),
    ])

    const bcf = await byName('Haus-A')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('<Filename>Haus-A_V4.ifc</Filename>')
  })

  it('never resolves a model that is still being extracted', async () => {
    vi.mocked(listBimModels).mockResolvedValue([
      model({ id: 'm-new', filename: 'Haus-A_V4.ifc', status: 'pending' }),
      model({ id: 'm-3', filename: 'Haus-A_V3.ifc' }),
    ])

    const bcf = await byName('Haus-A')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('<Filename>Haus-A_V3.ifc</Filename>')
  })

  it('refuses a name no model in the project carries', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])

    await expect(byName('Haus-B.ifc')).rejects.toThrow(/not found/i)
  })

  it('refuses a model id belonging to another project', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(
      model({ id: 'm-other', filename: 'Anderes-Haus.ifc', projectId: 'proj-2' })
    )

    await expect(
      run({ modelId: 'm-other', buildingClass: 4, mainUse: null })
    ).rejects.toThrow(/not found in this project/i)
  })

  it('reads the confirmations of the project, not of the model', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])
    vi.mocked(listBimCheckConfirmations).mockResolvedValue([
      {
        ruleId: 'oib2-fire-resistance-load-bearing',
        modelId: 'm-3',
        confirmedBy: 'brandschutz@example.at',
        note: 'Gutachten liegt vor',
        confirmedAt: new Date('2026-05-05T08:00:00.000Z'),
      },
    ])

    const bcf = await byName('Haus-A_V3.ifc')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(listBimCheckConfirmations).toHaveBeenCalledWith('org-1', 'proj-1', expect.objectContaining({ kind: 'shelves' }))
    expect(markup).toContain('TopicStatus="Closed"')
    expect(markup).toContain('Gutachten liegt vor')
  })

  it('names the exporting user as the topic author, not the confirming one', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])
    vi.mocked(listBimCheckConfirmations).mockResolvedValue([CONFIRMATION])
    vi.mocked(resolvePeople).mockResolvedValue(new Map([['user-2', FIRE_PLANNER]]))

    const bcf = await byName('Haus-A_V3.ifc')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('<CreationAuthor>planer@example.at</CreationAuthor>')
    expect(markup).toContain('<Author>brandschutz@example.at</Author>')
    expect(markup).not.toContain('user-2')
  })

  it('writes a confirming person the directory no longer names as unknown', async () => {
    vi.mocked(listBimModels).mockResolvedValue([model({ id: 'm-3', filename: 'Haus-A_V3.ifc' })])
    vi.mocked(listBimCheckConfirmations).mockResolvedValue([CONFIRMATION])

    const bcf = await byName('Haus-A_V3.ifc')
    const markup = [...readZipEntries(bcf.bytes).entries()].find(([p]) => p.endsWith('markup.bcf'))?.[1] ?? ''

    expect(markup).toContain('<Author>unknown</Author>')
  })

  it('refuses every export when the feature is off for the organization', async () => {
    const { isIfcModelsEnabled } = await import('@/lib/authz/feature-flags')
    vi.mocked(isIfcModelsEnabled).mockReturnValueOnce(false)

    await expect(byName('Haus-A_V3.ifc')).rejects.toThrow(/not enabled/i)
  })
})

describe('confirming and withdrawing against the right building', () => {
  const OTHER = model({ id: 'm-other', filename: 'Anderes-Haus.ifc', projectId: 'proj-2' })

  it('refuses to record a confirmation against another project’s model', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(OTHER)

    await expect(
      confirmAccessibleCheck(SESSION, 'proj-1', {
        ruleId: 'oib2-fire-resistance-load-bearing',
        modelId: 'm-other',
        note: null,
      })
    ).rejects.toThrow(/not found in this project/i)
    expect(upsertBimCheckConfirmation).not.toHaveBeenCalled()
  })

  it('refuses to withdraw against another project’s model', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(OTHER)

    await expect(
      withdrawAccessibleCheck(SESSION, 'proj-1', 'oib2-fire-resistance-load-bearing', 'm-other')
    ).rejects.toThrow(/not found in this project/i)
    expect(deleteBimCheckConfirmation).not.toHaveBeenCalled()
  })

  it('records one against a model this project does hold', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(model({ id: 'm-3', filename: 'Haus-A_V3.ifc' }))

    await confirmAccessibleCheck(SESSION, 'proj-1', {
      ruleId: 'oib2-fire-resistance-load-bearing',
      modelId: 'm-3',
      note: 'Gutachten liegt vor',
    })

    expect(upsertBimCheckConfirmation).toHaveBeenCalledWith({
      organizationId: 'org-1',
      projectId: 'proj-1',
      ruleId: 'oib2-fire-resistance-load-bearing',
      modelId: 'm-3',
      confirmedBy: 'user-1',
      note: 'Gutachten liegt vor',
    })
  })

  it('refuses to confirm a rule that is a hint at the project site', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(model({ id: 'm-3', filename: 'Haus-A_V3.ifc' }))
    vi.mocked(contextForPage).mockResolvedValueOnce(contextAt('AT-6', 'none'))

    await expect(
      confirmAccessibleCheck(SESSION, 'proj-1', { ruleId: 'oib2-fire-resistance-load-bearing', modelId: 'm-3', note: null })
    ).rejects.toMatchObject({ status: 409 })
    expect(upsertBimCheckConfirmation).not.toHaveBeenCalled()
  })

  it('accepts an org-wide Archiv model, which every project may speak for', async () => {
    vi.mocked(findBimModelById).mockResolvedValue(
      model({ id: 'm-archiv', filename: 'OIB-Muster.ifc', projectId: null })
    )

    await expect(
      confirmAccessibleCheck(SESSION, 'proj-1', {
        ruleId: 'oib2-fire-resistance-load-bearing',
        modelId: 'm-archiv',
        note: null,
      })
    ).resolves.toBeUndefined()
  })
})
