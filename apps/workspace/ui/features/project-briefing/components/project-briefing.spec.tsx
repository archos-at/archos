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
const briefing: Briefing = { projectId: 'p1', projectName: 'School extension', phase: null, toAsk: [anna], areLeads: true, asksInChat: true, documents: [], decisions: [], folderToAskFor: null }

beforeEach(() => setComposerPrefill.mockReset())

describe('the project at a glance', () => {
  it('writes a first question to the lead, for the reader to send', async () => {
    render(<ProjectBriefing briefing={briefing} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask Anna Erste' }))
    expect(setComposerPrefill).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/^@Anna Erste /), [{ targetId: 'anna', display: 'Anna Erste' }])
  })

  it('asks all leads at once, but only one of a team nobody leads', async () => {
    const { rerender } = render(<ProjectBriefing briefing={{ ...briefing, toAsk: [anna, bert] }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask the project leads' }))
    expect(setComposerPrefill.mock.lastCall?.[1]).toHaveLength(2)
    rerender(<ProjectBriefing briefing={{ ...briefing, toAsk: [anna, bert], areLeads: false }} />)
    expect(screen.getByRole('button', { name: 'Ask Anna Erste' })).toBeVisible()
  })

  it('asks by mail where the office does not write to one another in chats', () => {
    const { rerender } = render(<ProjectBriefing briefing={{ ...briefing, asksInChat: false }} />)
    expect(screen.getByRole('link', { name: 'Ask Anna Erste' })).toHaveAttribute('href', expect.stringMatching(/^mailto:anna@office\.example\?subject=School%20extension&body=Hello/))
    rerender(<ProjectBriefing briefing={{ ...briefing, asksInChat: false, toAsk: [bert] }} />)
    expect(screen.queryByTestId('project-briefing-ask')).toBeNull()
  })

  it('names documents only where others filed some or none are there', () => {
    const { rerender } = render(<ProjectBriefing briefing={briefing} />)
    expect(screen.getByText(/No documents yet/)).toBeVisible()
    rerender(<ProjectBriefing briefing={{ ...briefing, documents: null }} />)
    expect(screen.queryByText(/No documents yet/)).toBeNull()
  })

  it('says that no phase is recorded instead of leaving the reader to look for it', () => {
    const { rerender } = render(<ProjectBriefing briefing={briefing} />)
    expect(screen.getByText('Not recorded yet.')).toBeVisible()
    rerender(<ProjectBriefing briefing={{ ...briefing, phase: 'Einreichung' }} />)
    expect(screen.getByText('Einreichung')).toBeVisible()
  })

  it('asks for the missing folder where it says that it is missing', async () => {
    api.askForServerFolder.mockResolvedValue({ asked: true, askedOf: ['Anna Erste'] })
    render(<ProjectBriefing briefing={{ ...briefing, folderToAskFor: { asked: false, askedOf: ['Anna Erste'] } }} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask for the folder' }))
    expect(api.askForServerFolder).toHaveBeenCalledExactlyOnceWith('p1')
    expect(await screen.findByText(/^Asked: Anna Erste\./)).toBeVisible()
  })
})
