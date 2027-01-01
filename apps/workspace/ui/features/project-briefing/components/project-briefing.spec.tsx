import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { render, screen } from '@/test-utils'
import type { ProjectBriefing as Briefing } from '@/lib/projects/project-briefing-types'

const api = vi.hoisted(() => ({ askForServerFolder: vi.fn() }))
vi.mock('@/adapters/api/file-server-client', async (original) => ({ ...(await original<object>()), ...api }))
const setComposerPrefill = vi.hoisted(() => vi.fn())
vi.mock('@/features/chat/store', () => ({ useChatStore: (pick: (state: object) => unknown) => pick({ setComposerPrefill }) }))

import { ProjectBriefing } from './project-briefing'

const anna = { userId: 'anna', name: 'Anna Erste', email: 'anna@office.example' }
const bert = { userId: 'bert', name: 'Bert Zweiter', email: null }
const ask: Extract<Briefing, { kind: 'ask' }> = { kind: 'ask', projectName: 'School extension', toAsk: [anna], areLeads: true, asksInChat: true }

beforeEach(() => setComposerPrefill.mockReset())

describe('where a newcomer begins in a project', () => {
  it('is its newest files, by name and day alone', () => {
    render(<ProjectBriefing briefing={{ kind: 'files', files: [{ name: 'EG.pdf', href: '/app/eg', at: null }] }} />)
    expect(screen.getByRole('link', { name: 'EG.pdf' })).toHaveAttribute('href', '/app/eg')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('is filing the documents for the person who set the project up', () => {
    render(<ProjectBriefing briefing={{ kind: 'documents', projectId: 'p1' }} />)
    expect(screen.getByRole('link', { name: 'Add documents' })).toHaveAttribute('href', '/app/projects/p1/files')
  })

  it('is a first question to the lead where there are none, for the reader to send', async () => {
    render(<ProjectBriefing briefing={ask} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask Anna Erste' }))
    expect(setComposerPrefill).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^@Anna Erste /), [{ targetId: 'anna', display: 'Anna Erste' }])
  })

  it('asks all leads at once, but only one of a team nobody leads', async () => {
    const { rerender } = render(<ProjectBriefing briefing={{ ...ask, toAsk: [anna, bert] }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask the project leads' }))
    expect(setComposerPrefill.mock.lastCall?.[1]).toHaveLength(2)
    rerender(<ProjectBriefing briefing={{ ...ask, toAsk: [anna, bert], areLeads: false }} />)
    expect(screen.getByRole('button', { name: 'Ask Anna Erste' })).toBeVisible()
  })

  it('asks by mail where the office does not write to one another in chats', () => {
    const { rerender } = render(<ProjectBriefing briefing={{ ...ask, asksInChat: false }} />)
    expect(screen.getByRole('link', { name: 'Ask Anna Erste' })).toHaveAttribute('href', expect.stringMatching(/^mailto:anna@office\.example\?subject=School%20extension&body=Hello/))
    rerender(<ProjectBriefing briefing={{ ...ask, asksInChat: false, toAsk: [bert] }} />)
    expect(screen.queryByTestId('project-briefing-ask')).toBeNull()
  })

  it('is the missing folder where nobody assigned one, asked for in place', async () => {
    api.askForServerFolder.mockResolvedValue({ asked: true, askedOf: ['Anna Erste'] })
    render(<ProjectBriefing briefing={{ kind: 'folder', projectId: 'p1', folder: { asked: false, askedOf: ['Anna Erste'] } }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask for the folder' }))
    expect(api.askForServerFolder).toHaveBeenCalledExactlyOnceWith('p1')
    expect(await screen.findByText(/^Asked: Anna Erste\./)).toBeVisible()
  })
})
