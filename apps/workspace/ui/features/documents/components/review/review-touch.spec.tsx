// @disk-inputs: ../../contracts/wire/v2/**, ../contracts/wire/v2, contracts/wire/v2
import { beforeEach, describe, expect, it, vi } from 'vitest'
import userEvent from '@testing-library/user-event'
import { fireEvent, render, screen, within } from '@/test-utils'
import { useChatStore } from '@/features/chat/store'
import { scriptedRoom, Harness, serve, captureSurface } from './review.fixtures'

beforeEach(() => useChatStore.setState({ currentUserId: 'user_me' }))
beforeEach(() => {
  vi.restoreAllMocks()
  window.sessionStorage.clear()
})

describe('marking on a touch screen', () => {
  const press = (capture: HTMLElement, pointerId: number, at: [number, number], to = at, pointerType = 'mouse') => {
    fireEvent.pointerDown(capture, { button: 0, clientX: at[0], clientY: at[1], pointerId, pointerType })
    fireEvent.pointerMove(capture, { clientX: to[0], clientY: to[1], pointerId, pointerType })
    fireEvent.pointerUp(capture, { clientX: to[0], clientY: to[1], pointerId, pointerType })
  }

  it('sets a point on release, and frames the place a press travelled over', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'point tool' }))
    const capture = captureSurface()

    press(capture, 1, [80, 120], [83, 121])
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
    expect(screen.queryByTestId('review-draft-region')).toBeNull()
  })

  it('leaves the focus in the draft: the mouse events after the tap are not sent', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'point tool' }))
    const capture = captureSurface()
    press(capture, 1, [80, 120], [80, 120], 'touch')

    expect(screen.getByTestId('review-draft-body')).toHaveFocus()
    const lifted = new Event('touchend', { bubbles: true, cancelable: true })
    capture.dispatchEvent(lifted)
    expect(lifted.defaultPrevented).toBe(true)
  })

  it('leaves a later tap alone when the point was set with a mouse or a pen', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    for (const pointerType of ['mouse', 'pen']) {
      await userEvent.click(screen.getByRole('button', { name: 'point tool' }))
      const capture = captureSurface()
      press(capture, 1, [80, 120], [80, 120], pointerType)
      const lifted = new Event('touchend', { bubbles: true, cancelable: true })
      capture.dispatchEvent(lifted)
      expect(lifted.defaultPrevented).toBe(false)
    }
  })

  it('takes a drag with „Anmerkung" in hand for a frame, as a touch screen sets one (decision 8)', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'point tool' }))
    press(captureSurface(), 1, [80, 120], [260, 300], 'touch')

    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
    expect(screen.getByTestId('review-draft-region')).toBeInTheDocument()
  })

  it('gives the page back to two fingers: a second finger cancels the box being drawn', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'region tool' }))
    const capture = captureSurface()
    fireEvent.pointerDown(capture, { button: 0, clientX: 80, clientY: 120, pointerId: 1, pointerType: 'touch' })
    fireEvent.pointerDown(capture, { button: 0, clientX: 300, clientY: 320, pointerId: 2, pointerType: 'touch' })
    fireEvent.pointerMove(capture, { clientX: 320, clientY: 330, pointerId: 1, pointerType: 'touch' })
    fireEvent.pointerUp(capture, { clientX: 320, clientY: 330, pointerId: 2, pointerType: 'touch' })
    fireEvent.pointerUp(capture, { clientX: 320, clientY: 330, pointerId: 1, pointerType: 'touch' })
    expect(screen.queryByTestId('review-draft')).toBeNull()
  })

  it('returns to navigating once a finger has set its mark, so the next drag scrolls', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'region tool' }))
    press(captureSurface(), 1, [80, 120], [320, 300], 'touch')
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
    expect(within(screen.getByTestId('sheet')).queryByTestId('review-capture')).toBeNull()
  })

  it('a mouse keeps its tool for the next mark', async () => {
    serve([])
    render(<Harness transport={scriptedRoom().transport} />)
    await screen.findByTestId('review-empty')
    await userEvent.click(screen.getByRole('button', { name: 'region tool' }))
    press(captureSurface(), 1, [80, 120], [320, 300])
    expect(await screen.findByTestId('review-draft')).toBeInTheDocument()
    expect(within(screen.getByTestId('sheet')).getByTestId('review-capture')).toBeInTheDocument()
  })
})
