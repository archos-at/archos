import userEvent from '@testing-library/user-event'
import { act, render, screen, waitFor, within } from '@/test-utils'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { foldScene } from '@/test-utils/work-list-scenes'
import { subagentCitations, subagentScene } from '@/test-utils/subagent-scene'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { offerSubagentControls } from '../../lib/subagent-controls'
import { useOpenSubagent } from '../../stores/open-subagent'
import { ChatThinking } from '../ChatThinking'
import { SubagentStage } from './subagent-stage'

const at = (until: number, fails = false) => foldScene(subagentScene({ until, fails }))
const chat = (steps: StoredThinkingStep[], live: boolean) => (
  <SubagentStage>
    <ChatThinking steps={steps} isThinking={live} citations={live ? undefined : subagentCitations()} />
  </SubagentStage>
)
const row = (name: RegExp) => within(screen.getByTestId('subagent-list')).getByRole('button', { name, hidden: true })
const session = () => within(screen.getByRole('dialog'))
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

beforeEach(() => act(() => useOpenSubagent.getState().leave()))

describe('the session of a subagent', () => {
  test('shows its task, steps, sources and report, and leads back to its line', async () => {
    const user = userEvent.setup()
    render(chat(at(8500), true))
    await user.click(row(/^Absturzsicherungen/))
    expect(session().getByTestId('subagent-brief')).toHaveTextContent(/^Höhe der Geländer/)
    expect(session().getAllByTestId('work-row')).toHaveLength(2)
    expect(within(session().getByRole('region', { name: 'Report' })).getByText(/1,10 m, Brandschutzkonzept/)).toBeInTheDocument()
    expect(within(session().getByRole('region', { name: 'Sources' })).getAllByRole('listitem')).toHaveLength(2)
    expect(row(/^Absturzsicherungen/).closest('[inert]')).not.toBeNull()

    await user.click(session().getByRole('button', { name: 'Back to the chat' }))
    await gone()
    expect(row(/^Absturzsicherungen/)).toHaveFocus()
    expect(row(/^Absturzsicherungen/).closest('[inert]')).toBeNull()
  })

  test('its name is the title, and the title leads to the others with what has become of them', async () => {
    const user = userEvent.setup()
    render(chat(at(8500), true))
    await user.click(row(/^Fluchtwege/))
    await user.click(session().getByRole('button', { name: /^Fluchtwege ?, working$/ }))
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Fluchtwege, working',
      'Absturzsicherungen, done',
      'Brandabschnitte, working',
    ])
    expect(screen.getByRole('menuitem', { current: true })).toHaveTextContent('Fluchtwege')

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument())
    expect(session().getByRole('button', { name: /^Fluchtwege ?, working$/ })).toBeInTheDocument()

    await user.click(session().getByRole('button', { name: /^Fluchtwege ?, working$/ }))
    await user.click(screen.getByRole('menuitem', { name: /^Absturzsicherungen/ }))
    expect(session().getByRole('button', { name: /^Absturzsicherungen ?, done$/ })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    await gone()
    expect(row(/^Absturzsicherungen/)).toHaveFocus()
  })

  test('goes on while somebody is in it: the report arrives, the field leaves, and the answer is announced', async () => {
    const user = userEvent.setup()
    const withdraw = offerSubagentControls({ say: vi.fn(), stop: vi.fn() })
    const { rerender } = render(chat(at(8500), true))
    await user.click(row(/^Fluchtwege/))
    expect(session().getByRole('textbox')).toBeInTheDocument()
    rerender(chat(at(13_000), true))
    expect(session().getByRole('region', { name: 'Report' })).toBeInTheDocument()
    await waitFor(() => expect(session().queryByRole('textbox')).not.toBeInTheDocument())
    expect(session().queryByText('Answer ready')).not.toBeInTheDocument()
    rerender(chat(at(Infinity), false))
    await user.click(session().getByRole('button', { name: 'Answer ready' }))
    await gone()
    expect(row(/^Fluchtwege/)).toHaveFocus()
    withdraw()
  })

  test('one that fails while somebody is in it says so there', async () => {
    const user = userEvent.setup()
    const { rerender } = render(chat(at(7000, true), true))
    await user.click(row(/^Brandabschnitte/))
    rerender(chat(at(9000, true), true))
    expect(session().getByText('Ended without a result')).toBeInTheDocument()
  })

  test('a word to it and a stop go to this subagent alone', async () => {
    const user = userEvent.setup()
    const controls = { say: vi.fn(), stop: vi.fn() }
    const withdraw = offerSubagentControls(controls)
    render(chat(at(8500), true))
    await user.click(row(/^Brandabschnitte/))
    await user.type(session().getByRole('textbox'), 'Nur die Tiefgarage{Enter}')
    expect(controls.say).toHaveBeenCalledWith('sections', 'Nur die Tiefgarage')
    expect(session().getByRole('textbox')).toHaveValue('')
    await user.click(session().getByRole('button', { name: 'Stop only this subtask' }))
    expect(controls.stop).toHaveBeenCalledWith('sections')
    expect(session().getByRole('button', { name: 'Stop only this subtask' })).toBeDisabled()
    withdraw()
  })

  test('a colleague who only watches is offered neither', async () => {
    const user = userEvent.setup()
    render(chat(at(8500), true))
    await user.click(row(/^Fluchtwege/))
    expect(session().queryByRole('textbox')).not.toBeInTheDocument()
  })

  test('a reload leads back into it', () => {
    act(() => useOpenSubagent.setState({ runId: 'rails', pressed: false }))
    render(chat(at(Infinity), false))
    expect(session().getByTestId('subagent-brief')).toHaveTextContent(/^Höhe der Geländer/)
  })
})
