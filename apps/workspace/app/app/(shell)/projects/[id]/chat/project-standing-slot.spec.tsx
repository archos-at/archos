import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'

vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (run: (session: object) => unknown) => run({}) }))
vi.mock('@/lib/projects/project-standing', () => ({ getProjectStanding: async () => null }))
vi.mock('@/lib/projects/project-briefing', () => ({ needsBriefing: async () => false, getProjectBriefing: async () => null, getBriefedServer: async () => null }))
vi.mock('@/lib/projects/project-starters', () => ({ getProjectStarters: async () => null }))

import { CadOfferProvider } from '@/features/cad'
import { ProjectStandingSlot } from './project-standing-slot'

describe('what stands below a new chat of a project', () => {
  it('holds the offer for the CAD program in a project without a model too', async () => {
    render(<CadOfferProvider offered>{await ProjectStandingSlot({ projectId: 'p1' })}</CadOfferProvider>)
    expect((await screen.findByRole('link', { name: 'Set up' })).getAttribute('href')).toBe('/app/cad')
  })
})
