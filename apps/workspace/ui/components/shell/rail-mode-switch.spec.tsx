import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, test, vi } from 'vitest'

import { RailChatsSource } from './rail-chats'
import { RailModeSwitch } from './rail-mode-switch'
import { useRailSide } from './rail-side'
import { recordRecentProject } from './recent-projects'

const push = vi.hoisted(() => vi.fn())
const prefetch = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, prefetch }) }))

const warm = vi.fn()
const show = (mode: 'personal' | 'project' = 'personal', projectIds: readonly string[] = ['p1', 'p2']) =>
  render(
    <RailChatsSource value={{ items: [], allHref: '/app/personal/chat', onWarmOtherSide: warm }}>
      <RailModeSwitch mode={mode} projectIds={projectIds} collapsed={false} tourAnchor="side-switch" />
    </RailChatsSource>
  )
const thumb = (): HTMLElement => document.querySelector<HTMLElement>('[data-slot="rail-mode-thumb"]')!

beforeEach(() => {
  push.mockReset()
  prefetch.mockReset()
  warm.mockReset()
  act(() => useRailSide.getState().settle())
  recordRecentProject('p1')
})

describe('the Persönlich | Projekt switch moves at once (the rail’s transition)', () => {
  test('a click slides the thumb before the route lands, and navigates once', async () => {
    const user = userEvent.setup()
    show()
    expect(thumb()).not.toHaveClass('translate-x-full')

    await user.click(screen.getByRole('link', { name: 'Project' }))

    expect(thumb()).toHaveClass('translate-x-full')
    expect(useRailSide.getState().pending).toEqual({ mode: 'project', projectId: 'p1' })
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
    expect(useRailSide.getState().pending).toEqual({ mode: 'project', projectId: 'p2' })
  })

  test('with no recent project of this office it opens the projects, and warms them, not the other office’s', async () => {
    recordRecentProject('other-office')
    const user = userEvent.setup()
    show('personal', ['p3'])

    await user.hover(screen.getByTestId('rail-mode-switch'))
    await user.click(screen.getByRole('link', { name: 'Project' }))

    expect(prefetch).toHaveBeenCalledWith('/app/projects')
    expect(push.mock.calls).toEqual([['/app/projects']])
    expect(useRailSide.getState().pending).toBeNull()
  })
})
