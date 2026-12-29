import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@/test-utils'
import { displayNone } from '@/test-utils/display-none'

import { useEffortStore } from '../../stores/effort-store'
import { EffortDial, type EffortDialHandle, resetEffortDialDefaultRequest } from './EffortDial'

function mockOrgSettings(settings: Record<string, unknown>) {
  const fetchMock = vi.fn(
    async () => new Response(JSON.stringify({ settings: { settings } }), { status: 200 })
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function placeChip({ shown }: { shown: boolean }) {
  let chipShown = shown
  const observed: Array<{ target: Element; notify: () => void }> = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private readonly callback: ResizeObserverCallback) {}
      observe(target: Element): void {
        observed.push({ target, notify: () => this.callback([], this as unknown as ResizeObserver) })
      }
      unobserve(): void {}
      disconnect(): void {}
    }
  )
  const computed = globalThis.getComputedStyle.bind(globalThis)
  vi.spyOn(globalThis, 'getComputedStyle').mockImplementation((element, pseudo) => {
    const style = computed(element, pseudo)
    if (chipShown || !(element instanceof HTMLElement) || element.dataset.testid !== 'effort-dial-trigger') {
      return style
    }
    return displayNone(style)
  })
  return {
    resize(element: Element, next: { shown: boolean }): void {
      chipShown = next.shown
      act(() => {
        for (const watch of observed) if (watch.target === element) watch.notify()
      })
    },
  }
}

describe('EffortDial', () => {
  beforeEach(() => {
    resetEffortDialDefaultRequest()
    useEffortStore.setState({ orgDefault: 'medium', draft: null, byConversation: {} })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it("shows the organization's default on a chat that never chose", async () => {
    mockOrgSettings({ chatReasoningEffort: 'low' })
    render(<EffortDial conversationId="c1" />)

    await waitFor(() => expect(screen.getByTestId('effort-dial-trigger')).toHaveTextContent('Low'))
  })

  it('moves this chat, and only this chat, along the dial', async () => {
    mockOrgSettings({})
    render(<EffortDial conversationId="c1" />)

    fireEvent.click(screen.getByTestId('effort-dial-trigger'))
    const slider = await screen.findByTestId('effort-dial-slider')
    fireEvent.change(slider, { target: { value: '4' } })

    expect(screen.getByTestId('effort-dial-level')).toHaveTextContent('Maximum')
    expect(screen.getByTestId('effort-dial-level').querySelector('.animate-text-lands')).toBeNull()
    expect(slider).toHaveAttribute('aria-valuetext', 'Maximum')
    expect(useEffortStore.getState().levelForSend('c1')).toBe('xhigh')
    expect(useEffortStore.getState().levelForSend('c2')).toBe('medium')
  })

  it('warns while Maximum is chosen, and only then', async () => {
    mockOrgSettings({})
    render(<EffortDial conversationId="c1" />)

    fireEvent.click(screen.getByTestId('effort-dial-trigger'))
    const slider = await screen.findByTestId('effort-dial-slider')
    expect(screen.queryByTestId('effort-dial-maximum-warning')).not.toBeInTheDocument()

    fireEvent.change(slider, { target: { value: '4' } })
    expect(screen.getByTestId('effort-dial-maximum-warning')).toHaveTextContent(
      'Rarely smarter than High'
    )
    expect(screen.getByTestId('effort-dial-trigger')).toHaveClass('text-warning')

    fireEvent.change(slider, { target: { value: '3' } })
    await waitFor(() =>
      expect(screen.queryByTestId('effort-dial-maximum-warning')).not.toBeInTheDocument()
    )
    expect(screen.getByTestId('effort-dial-trigger')).not.toHaveClass('text-warning')
  })

  it('keeps the product default when the settings cannot be read', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('nope', { status: 500 }))
    )
    render(<EffortDial conversationId="c1" />)

    await waitFor(() => expect(fetch).toHaveBeenCalled())
    expect(screen.getByTestId('effort-dial-trigger')).toHaveTextContent('Medium')
  })

  it('asks for the organization default again after a read that failed', async () => {
    const fetchMock = vi.fn(async () => new Response('nope', { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    const first = render(<EffortDial conversationId="c1" />)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    first.unmount()

    mockOrgSettings({ chatReasoningEffort: 'low' })
    render(<EffortDial conversationId="c1" />)

    await waitFor(() => expect(screen.getByTestId('effort-dial-trigger')).toHaveAccessibleName(expect.stringContaining('Low')))
  })

  it('hands the focus to the field it is given when it hides while focused', async () => {
    mockOrgSettings({})
    const field = { current: null as HTMLTextAreaElement | null }
    const Row = ({ hidden }: { hidden: boolean }) => (
      <>
        <textarea aria-label="field" ref={(node) => void (field.current = node)} />
        <EffortDial conversationId="c1" hidden={hidden} focusOnHide={field} />
      </>
    )
    const { rerender } = render(<Row hidden={false} />)
    const trigger = screen.getByTestId('effort-dial-trigger')
    trigger.focus()
    expect(trigger).toHaveFocus()

    rerender(<Row hidden />)
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus()
  })

  it('hands the focus on from the open slider too, and it stays handed on', async () => {
    mockOrgSettings({})
    const field = { current: null as HTMLTextAreaElement | null }
    const Row = ({ hidden }: { hidden: boolean }) => (
      <>
        <textarea aria-label="field" ref={(node) => void (field.current = node)} />
        <EffortDial conversationId="c1" hidden={hidden} focusOnHide={field} />
      </>
    )
    const { rerender } = render(<Row hidden={false} />)
    fireEvent.click(screen.getByTestId('effort-dial-trigger'))
    const slider = await screen.findByRole('slider')
    slider.focus()

    rerender(<Row hidden />)
    await waitFor(() => expect(screen.queryByTestId('effort-dial')).not.toBeInTheDocument())
    expect(screen.getByRole('textbox', { name: 'field' })).toHaveFocus()
  })

  it('lets go of the focus when it hides with nowhere given to send it', () => {
    mockOrgSettings({})
    const { rerender } = render(<EffortDial conversationId="c1" />)
    const trigger = screen.getByTestId('effort-dial-trigger')
    trigger.focus()

    rerender(<EffortDial conversationId="c1" hidden />)
    expect(trigger).not.toHaveFocus()
  })

  it('opens with the focus on the slider, not on its help, so one Escape closes it', async () => {
    mockOrgSettings({})
    render(<EffortDial conversationId="c1" />)

    fireEvent.click(screen.getByTestId('effort-dial-trigger'))
    const slider = await screen.findByTestId('effort-dial-slider')
    await waitFor(() => expect(slider).toHaveFocus())

    fireEvent.keyDown(slider, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('effort-dial')).not.toBeInTheDocument())
  })

  it('closes the slider when its chip leaves the row, as on turning a tablet, so it never hangs from a box that is gone', async () => {
    mockOrgSettings({})
    const chip = placeChip({ shown: true })
    render(<EffortDial conversationId="c1" />)
    const trigger = screen.getByTestId('effort-dial-trigger')
    fireEvent.click(trigger)
    await screen.findByTestId('effort-dial-slider')

    chip.resize(trigger, { shown: false })
    await waitFor(() => expect(screen.queryByTestId('effort-dial')).not.toBeInTheDocument())
  })

  it('closes the slider opened from the paperclip when its chip comes back into the row, as on plugging in a mouse', async () => {
    mockOrgSettings({})
    const chip = placeChip({ shown: false })
    const dial = createRef<EffortDialHandle>()
    render(
      <>
        <button type="button">Paperclip</button>
        <EffortDial ref={dial} conversationId="c1" />
      </>
    )
    act(() => dial.current!.openFrom(screen.getByRole('button', { name: 'Paperclip' })))
    await screen.findByTestId('effort-dial-slider')

    chip.resize(screen.getByTestId('effort-dial-trigger'), { shown: true })
    await waitFor(() => expect(screen.queryByTestId('effort-dial')).not.toBeInTheDocument())
  })

  it('notices its chip leave the row when only the row around it resized, as when a hidden row comes back narrower', () => {
    mockOrgSettings({})
    const chip = placeChip({ shown: true })
    const onMenuEntry = vi.fn()
    render(
      <div data-testid="row">
        <EffortDial conversationId="c1" onMenuEntry={onMenuEntry} />
      </div>
    )
    expect(onMenuEntry).toHaveBeenLastCalledWith(null)

    chip.resize(screen.getByTestId('row'), { shown: false })
    expect(onMenuEntry).toHaveBeenLastCalledWith('Effort: Medium')
  })
})
