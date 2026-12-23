/**
 * @vitest-environment node
 */
import { beforeEach, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'

const listAccessibleModels = vi.fn()
vi.mock('@/lib/bim/model-service', () => ({ listAccessibleModels }))
vi.mock('@/lib/organizations/time-zone', () => ({ officeTimeZone: vi.fn(async () => 'Europe/Vienna') }))
vi.mock('@/lib/bim/with-filed-state', () => ({
  withFiledState: vi.fn(async (_session: object, _projectId: string, models: object[]) =>
    models.map((model) => ({ ...model, filed: { version: 2, at: '2026-12-22T15:05:00.000Z', by: 'Anna Berger', copied: true } }))
  ),
}))

const { filedModelsForTurn } = await import('./filed-models')
const session = (featureFlags: string[]) => ({ organizationId: 'org', userId: 'user', featureFlags }) as unknown as AuthorizedSession
const BOTH = ['cad-connector', 'ifc-models']

beforeEach(() => {
  vi.stubEnv('REQUIRE_AUTH', 'true')
  listAccessibleModels.mockReset().mockResolvedValue([
    { projectId: 'p1', status: 'ready', displayName: null, filename: 'Haus.ifc' },
    { projectId: 'p1', status: 'extracting', displayName: null, filename: 'Neu.ifc' },
    { projectId: null, status: 'ready', displayName: null, filename: 'Bibliothek.ifc' },
  ])
})

it('names the project’s own readable models with the state each is of, in the office’s time', async () => {
  expect(await filedModelsForTurn(session(BOTH), 'p1')).toEqual([{ name: 'Haus.ifc', at: '2026-12-22 16:05', by: 'Anna Berger' }])
})

it('says nothing in an office without a CAD connection, and reads nothing for it', async () => {
  expect(await filedModelsForTurn(session(['ifc-models']), 'p1')).toEqual([])
  expect(listAccessibleModels).not.toHaveBeenCalled()
})
