import { describe, expect, it, vi } from 'vitest'
import type { AuthorizedSession } from '@/lib/auth/types'
import { showInModel } from './show-service'
import { WINDOW_WITHOUT_ZOOM } from './shown-view'

vi.mock('@/lib/agent-api/person-decision', () => ({ callDecisionSource: () => 'agent' }))
vi.mock('@/lib/agent-api/acting-session', () => ({ actingReaderIsAgent: () => true, actingTurn: () => null }))
vi.mock('./connection-service', () => ({ requireCadProject: vi.fn() }))
vi.mock('./ask', () => ({
  personOf: () => ({ organizationId: 'org', userId: 'user' }),
  modelOf: async () => ({ instance: { id: 'instance' } }),
  ask: async () => ({ found: 1 }),
}))
vi.mock('./showing-repository', () => ({ replaceShowing: vi.fn(), findShowing: vi.fn(), endOtherShowing: vi.fn(), keepUnlessHeld: vi.fn() }))
vi.mock('./live', () => ({ tellPerson: vi.fn() }))

const show = (window?: '3d') =>
  showInModel({} as AuthorizedSession, 'project', { mode: 'select', groups: [{ color: '#d92d20', guids: ['guid'], ifcGlobalIds: [] }], window })

describe('what showing in the model answers', () => {
  it('passes on that a window named without zoom opened nothing, and says nothing otherwise', async () => {
    expect(await show('3d')).toEqual({ found: 1, windowNote: WINDOW_WITHOUT_ZOOM })
    expect(await show()).toEqual({ found: 1 })
  })
})
