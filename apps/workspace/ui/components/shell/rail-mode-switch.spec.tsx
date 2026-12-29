import type { JSX } from 'react'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { RailChatsSource } from './rail-chats'
import { RailModeSwitch } from './rail-mode-switch'
import type { RailMode } from './rail-mode'
import { shownSide, useRailSide } from './rail-side'
import { useProjectOverview } from './project-overview-entry'
import { recordRecentProject } from './recent-projects'

const push = vi.hoisted(() => vi.fn())
const prefetch = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, prefetch }) }))

const warm = vi.fn()
const NAMES: Record<string, string> = { p1: 'Seestadt D12', p2: 'Amtshaus Favoriten', p3: 'Lände 3' }
function Switch({ standing, projectIds, collapsed }: { standing: RailMode; projectIds: readonly string[]; collapsed: boolean }): JSX.Element {
  const pending = useRailSide((state) => state.pending)
  const { mode } = shownSide(pending, { mode: standing, projectId: standing === 'project' ? 'p1' : null })
  return <RailModeSwitch mode={mode} projects={projectIds.map((id) => ({ id, name: NAMES[id]! }))} collapsed={collapsed} tourAnchor="side-switch" />
}
const show = (mode: RailMode = 'personal', projectIds: readonly string[] = ['p1', 'p2'], collapsed = false) =>
  render(
    <RailChatsSource value={{ items: [], allHref: '/app/personal/chat', onWarmOtherSide: warm }}>
      <Switch standing={mode} projectIds={projectIds} collapsed={collapsed} />
    </RailChatsSource>
  )
const thumb = (): HTMLElement => document.querySelector<HTMLElement>('[data-slot="rail-mode-thumb"]')!

beforeEach(() => {
  push.mockReset()
  prefetch.mockReset()
  warm.mockReset()
  act(() => {
    useRailSide.getState().settle()
    useProjectOverview.getState().setOpen(false)
  })
  recordRecentProject('p1')
})

describe('the Persönlich | Projekt switch moves at once (the rail’s transition)', () => {
  test('the person’s own side is ink and a project is paper, open and folded', () => {
    const { unmount } = show('project')
    expect(thumb()).toHaveClass('bg-sheet')
    fireEvent.click(screen.getByTestId('rail-mode-personal'))
    expect(thumb()).toHaveClass('bg-primary')
    expect(screen.getByTestId('rail-mode-personal')).toHaveClass('text-primary-foreground')
    unmount()
    show('personal', ['p1'], true)
    expect(screen.getByTestId('rail-mode-project')).toHaveClass('bg-primary')
  })

  test('a click slides the thumb before the route lands, and navigates once', async () => {
    const user = userEvent.setup()
    show()
    expect(thumb()).not.toHaveClass('translate-x-full')

    await user.click(screen.getByRole('link', { name: 'Project' }))

    expect(thumb()).toHaveClass('translate-x-full')
    expect(useRailSide.getState().pending).toEqual({ mode: 'project', projectId: 'p1', path: '/app/projects/p1/chat' })
    expect(push.mock.calls).toEqual([['/app/projects/p1/chat']])
  })

  test('arrow keys stay on the page: only Enter on a side goes there', async () => {
    const user = userEvent.setup()
    show()
    screen.getByRole('link', { name: 'Personal' }).focus()

    await user.keyboard('{ArrowRight}{ArrowDown}{ArrowLeft}{ArrowUp}')
    expect(push).not.toHaveBeenCalled()

    await user.tab()
    expect(screen.getByRole('link', { name: 'Project' })).toHaveFocus()
    expect(push).not.toHaveBeenCalled()

    await user.keyboard('{Enter}')
    expect(push.mock.calls).toEqual([['/app/projects/p1/chat']])
    expect(screen.getByRole('link', { name: 'Project' })).toHaveFocus()
  })

  test('says which side is shown, and each side has an address of its own', () => {
    show('project')
    expect(screen.getByRole('navigation', { name: 'Personal or project' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Project' })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('link', { name: 'Personal' })).not.toHaveAttribute('aria-current')
    expect(screen.getByRole('link', { name: 'Project' })).toHaveAttribute('href', '/app/projects/p1/chat')
  })

  test('a click with Ctrl is left to the browser, which opens a tab', () => {
    show()
    const opened = fireEvent.click(screen.getByRole('link', { name: 'Project' }), { ctrlKey: true })
    expect(opened).toBe(true)
    expect(push).not.toHaveBeenCalled()
  })
})

describe('Projekt opens the last project of this office, never one the person cannot reach here', () => {
  test('a project last opened in another office is passed over for this office’s last one', async () => {
    recordRecentProject('p2')
    recordRecentProject('other-office')
    const user = userEvent.setup()
    show('personal', ['p1', 'p2'])

    await user.click(screen.getByRole('link', { name: 'Project' }))

    expect(push.mock.calls).toEqual([['/app/projects/p2/chat']])
    expect(useRailSide.getState().pending).toEqual({ mode: 'project', projectId: 'p2', path: '/app/projects/p2/chat' })
  })

  test('with no recent project of this office it opens the projects over the page, as every other way in does, and loads no page for them', async () => {
    recordRecentProject('other-office')
    const user = userEvent.setup()
    show('personal', ['p3'])

    await user.hover(screen.getByTestId('rail-mode-switch'))
    await user.click(screen.getByRole('link', { name: 'Project' }))

    expect(useProjectOverview.getState()).toMatchObject({ open: true, summon: 'pointer' })
    expect(prefetch).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(useRailSide.getState().pending).toBeNull()
  })
})

describe('folded, the switch stands upright: the person on top, the project below', () => {
  test('on the project side the person’s tile leads to the personal side', async () => {
    show('project', ['p1'], true)
    await userEvent.setup().click(screen.getByRole('link', { name: 'Personal' }))
    expect(push.mock.calls).toEqual([['/app/personal/chat']])
  })

  test('on the personal side the same tile leads back, and names the project it leads to', async () => {
    show('personal', ['p1'], true)
    await userEvent.setup().click(screen.getByRole('link', { name: 'Seestadt D12' }))
    expect(push.mock.calls).toEqual([['/app/projects/p1/chat']])
  })
})

describe('a chat that waits on the other side', () => {
  const showCalling = (mode: RailMode, count: number, collapsed = false) =>
    render(
      <RailChatsSource value={{ items: [], allHref: '/app/personal/chat', callingOnOtherSide: count }}>
        <Switch standing={mode} projectIds={['p1']} collapsed={collapsed} />
      </RailChatsSource>
    )

  test('puts the dot on the half that leads there, and says how many', () => {
    showCalling('project', 2)
    expect(screen.getByRole('link', { name: /Personal/ })).toContainElement(screen.getByTestId('rail-mode-calling'))
    expect(screen.getByTestId('rail-mode-calling')).toHaveTextContent('2 chats are waiting for you')
  })

  test('none, no dot; and folded, it stands on the person’s tile', () => {
    const { unmount } = showCalling('project', 0)
    expect(document.querySelector('[data-slot="your-turn-dot"]')).toBeNull()
    unmount()
    showCalling('project', 1, true)
    expect(document.querySelector('[data-slot="your-turn-dot"]')?.closest('a')).toHaveAttribute('href', '/app/personal/chat')
  })

  test('folded, the person’s own tile is ink, so the dot on it is the one drawn for ink', () => {
    const dot = () => document.querySelector('[data-slot="your-turn-dot"]')
    const { unmount } = showCalling('personal', 1, true)
    expect(dot()).toHaveClass('bg-your-turn-on-ink')
    expect(dot()?.closest('a')).toHaveClass('bg-primary')
    unmount()
    showCalling('project', 1, true)
    expect(dot()).toHaveClass('bg-your-turn')
  })
})
