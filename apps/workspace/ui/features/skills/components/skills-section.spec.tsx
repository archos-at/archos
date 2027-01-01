import { beforeEach, describe, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@/test-utils'

vi.mock('@/adapters/api/skills-client', async (importActual) => {
  const actual = await importActual<typeof import('@/adapters/api/skills-client')>()
  return {
    ...actual,
    listSkills: vi.fn(),
    updateSkill: vi.fn(),
    deleteSkill: vi.fn(),
    setCuratedSkillEnabled: vi.fn(),
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() },
}))

import * as client from '@/adapters/api/skills-client'
import { SkillsSection } from './skills-section'

const listSkillsMock = vi.mocked(client.listSkills)
const updateSkillMock = vi.mocked(client.updateSkill)
const setCuratedSkillEnabledMock = vi.mocked(client.setCuratedSkillEnabled)

function row(overrides: Partial<client.SkillListItem>): client.SkillListItem {
  return {
    id: 'skill-1',
    name: 'site-visit',
    description: 'Prepares a site visit.',
    body: 'Bring the plans.',
    metadata: {},
    origin: 'org',
    scope: 'organization',
    projectId: null,
    shadowedBy: null,
    canEdit: true,
    enabled: true,
    clonedFrom: null,
    categoryId: null,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  }
}

const PERSONAL = row({ id: 'u1', name: 'my-protocol', scope: 'user' })
const OFFICE = row({ id: 'o1', name: 'plan-run', scope: 'organization', canEdit: false })
const SHADOWED = row({ id: 'o2', name: 'my-protocol', scope: 'organization', shadowedBy: 'user', canEdit: false })
const PROJECT = row({ id: 'p1', name: 'handover', scope: 'project', projectId: 'proj-1' })
const OFFER = row({ id: null, name: 'submission-check', origin: 'platform', scope: 'platform', canEdit: false })

beforeEach(() => {
  vi.clearAllMocks()
  listSkillsMock.mockResolvedValue({ skills: [PERSONAL, OFFICE, SHADOWED, PROJECT, OFFER], categories: [] })
  updateSkillMock.mockResolvedValue(PERSONAL)
  setCuratedSkillEnabledMock.mockResolvedValue(OFFER)
})

describe('skills live on the page of who holds them (ADR-0203)', () => {
  test('a section stands with the skills the server read, and asks nothing', () => {
    render(<SkillsSection holder="user" canWrite initial={{ skills: [PERSONAL, OFFICE], categories: [] }} />)
    expect(screen.getAllByTestId('skill-row')).toHaveLength(1)
    expect(listSkillsMock).not.toHaveBeenCalled()
  })

  test('a person’s section lists their own skills only, as rows they may switch', async () => {
    render(<SkillsSection holder="user" canWrite />)
    const section = await screen.findByTestId('skills-section-user')
    await within(section).findByText('my-protocol')
    expect(within(section).queryByText('plan-run')).not.toBeInTheDocument()
    expect(within(section).queryByText('submission-check')).not.toBeInTheDocument()
    expect(within(section).getAllByTestId('skill-row')).toHaveLength(1)

    fireEvent.click(within(section).getByRole('switch'))
    await waitFor(() => expect(updateSkillMock).toHaveBeenCalledWith('u1', { enabled: false }))
  })

  test('the office section holds the office’s skills and the platform’s offers, and says which one wins', async () => {
    render(<SkillsSection holder="organization" canWrite />)
    const section = await screen.findByTestId('skills-section-organization')
    await within(section).findByText('plan-run')
    expect(within(section).getByText('submission-check')).toBeInTheDocument()
    expect(within(section).queryByText('handover')).not.toBeInTheDocument()
    expect(within(section).getByTestId('skill-note')).toHaveTextContent('Personal')
  })

  test('a reader without the right sees the office’s rows without a switch or a new button', async () => {
    render(<SkillsSection holder="organization" canWrite={false} />)
    const section = await screen.findByTestId('skills-section-organization')
    await within(section).findByText('plan-run')
    expect(within(section).queryByRole('switch')).not.toBeInTheDocument()
    expect(within(section).queryByTestId('new-skill')).not.toBeInTheDocument()
  })

  test('a project section asks for the project’s reach and names what else is in use there', async () => {
    render(<SkillsSection holder="project" projectId="proj-1" canWrite />)
    const section = await screen.findByTestId('skills-section-project')
    await within(section).findByText('handover')
    expect(listSkillsMock).toHaveBeenCalledWith('proj-1')
    expect(within(section).getByText('plan-run')).toBeInTheDocument()
    expect(within(section).getByText('Also in use here')).toBeInTheDocument()
  })

  test('deleting a skill from its details closes them', async () => {
    vi.mocked(client.deleteSkill).mockResolvedValue()
    render(<SkillsSection holder="user" canWrite initial={{ skills: [PERSONAL], categories: [] }} />)
    fireEvent.click(screen.getByText('my-protocol'))
    fireEvent.click(within(await screen.findByTestId('skill-detail')).getByRole('button', { name: 'Delete' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Delete skill' }))

    expect(await screen.findByTestId('skills-empty')).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByTestId('skill-detail')).not.toBeInTheDocument())
  })

  test('the editor, loaded on demand, opens for a new skill and again for an existing one', async () => {
    render(<SkillsSection holder="user" canWrite initial={{ skills: [PERSONAL], categories: [] }} />)
    fireEvent.click(screen.getByTestId('new-skill'))
    const editor = await screen.findByRole('dialog')
    expect(within(editor).getByTestId('skill-step-what')).toBeInTheDocument()

    fireEvent.click(within(editor).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    fireEvent.click(screen.getByText('my-protocol'))
    fireEvent.click(within(await screen.findByTestId('skill-detail')).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByDisplayValue('my-protocol')).toBeInTheDocument()
  })

  test('says so when a holder has no skills yet', async () => {
    listSkillsMock.mockResolvedValue({ skills: [], categories: [] })
    render(<SkillsSection holder="project" projectId="proj-1" canWrite={false} />)
    expect(await screen.findByTestId('skills-empty')).toHaveTextContent('This project has no skills of its own yet.')
  })
})
