import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@/test-utils'

const project = vi.hoisted(() => ({ standing: vi.fn(), needs: vi.fn(), briefing: vi.fn(), starters: vi.fn() }))
vi.mock('@/lib/auth/require-auth', () => ({ withPageSession: (run: (session: object) => unknown) => run({}) }))
vi.mock('@/lib/projects/project-standing', () => ({ getProjectStanding: project.standing }))
vi.mock('@/lib/projects/project-briefing', () => ({ needsBriefing: project.needs, getProjectBriefing: project.briefing, getBriefedServer: async () => null }))
vi.mock('@/lib/projects/project-starters', () => ({ getProjectStarters: project.starters }))

import { CadOfferProvider } from '@/features/cad'
import { ProjectStandingSlot } from './project-standing-slot'

const show = async () => render(<CadOfferProvider offered>{await ProjectStandingSlot({ projectId: 'p1' })}</CadOfferProvider>)
const question = () => screen.queryByRole('button', { name: 'Decisions in Minutes 3.pdf' })
const standing = { projectId: 'p1', newDocuments: [], moreNew: false, yourPoints: 0, yourOverduePoints: 0 }

beforeEach(() => {
  project.standing.mockResolvedValue(null)
  project.needs.mockResolvedValue(false)
  project.briefing.mockResolvedValue(null)
  project.starters.mockResolvedValue(null)
})

describe('what stands below a new chat of a project', () => {
  it('holds the offer for the CAD program in a project without a model too', async () => {
    await show()
    expect((await screen.findByRole('link', { name: 'Set up' })).getAttribute('href')).toBe('/app/cad')
  })

  it.each([
    ['a colleague who finds files of others', { kind: 'files', files: [{ name: 'EG.pdf', href: '/app/eg', at: null }] }],
    ['the person who filed everything', null],
  ])('offers the first questions once to %s', async (_, briefing) => {
    project.needs.mockResolvedValue(true)
    project.briefing.mockResolvedValue(briefing)
    project.standing.mockResolvedValue(standing)
    project.starters.mockResolvedValue([{ kind: 'decisions', documentName: 'Minutes 3.pdf' }])
    await show()
    expect(question()).toBeInTheDocument()
    expect(screen.queryAllByRole('link', { name: 'EG.pdf' })).toHaveLength(briefing ? 1 : 0)
  })

  it('says what waits for the person before it offers a question', async () => {
    project.standing.mockResolvedValue({ ...standing, yourPoints: 2 })
    project.starters.mockResolvedValue([{ kind: 'decisions', documentName: 'Minutes 3.pdf' }])
    await show()
    expect(question()).toBeNull()
    expect(screen.getByTestId('standing-points')).toBeInTheDocument()
  })
})
