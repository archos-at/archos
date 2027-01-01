import { useState } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@/test-utils'
import userEvent from '@testing-library/user-event'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from './dialog'
import { useOverlayLayer } from './overlay-layer'
import { PageSheet } from './page-sheet'

type OutsideHandler = ReturnType<typeof useOverlayLayer>['onInteractOutside']

const original = HTMLElement.prototype.getAnimations
afterEach(() => {
  HTMLElement.prototype.getAnimations = original
  vi.unstubAllGlobals()
})

let press: OutsideHandler
function Panel({ state }: { state: 'open' | 'closed' }) {
  const layer = useOverlayLayer<HTMLDivElement>(null)
  press = layer.onInteractOutside
  return <div ref={layer.ref} data-state={state} data-testid="panel" style={{ opacity: '0.4', transform: 'translateX(-40px)' }} />
}

const outside = () => new Event('outside', { cancelable: true }) as Parameters<OutsideHandler>[0]

describe('a panel on its way out', () => {
  test('does not take a press that began while it left for one that closes it again', () => {
    const { rerender } = render(<Panel state="closed" />)
    fireEvent.pointerDown(document.body)
    rerender(<Panel state="open" />)
    const ignored = outside()
    press(ignored)
    expect(ignored.defaultPrevented).toBe(true)

    fireEvent.pointerDown(document.body)
    const heard = outside()
    press(heard)
    expect(heard.defaultPrevented).toBe(false)
  })

  test('turns round where it stands', () => {
    class Effect {
      keyframes: Keyframe[] = [{ offset: 0, opacity: '1', transform: 'none' }, { offset: 1, opacity: '0', transform: 'translateX(-100%)' }]
      getKeyframes = () => this.keyframes
      setKeyframes = (next: Keyframe[]) => (this.keyframes = next)
    }
    const effect = new Effect()
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal('KeyframeEffect', Effect)
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    HTMLElement.prototype.getAnimations = () => [{ animationName: 'exit', playState: 'running', effect } as unknown as Animation]

    const { rerender } = render(<Panel state="open" />)
    const started = new Event('animationstart', { bubbles: true })
    act(() => void screen.getByTestId('panel').dispatchEvent(started))
    rerender(<Panel state="closed" />)
    frames.at(-1)?.(0)
    expect(effect.keyframes[0]).toEqual({ offset: 0, opacity: '0.4', transform: 'translateX(-40px)' })
    expect(effect.keyframes[1]).toEqual({ offset: 1, opacity: '0', transform: 'translateX(-100%)' })
  })
})

describe('the focus goes back to what opened the window', () => {
  test('also when a field in it asked for the focus by itself', async () => {
    render(
      <Dialog>
        <DialogTrigger asChild>
          <button type="button">Rename</button>
        </DialogTrigger>
        <DialogContent aria-describedby={undefined}>
          <DialogTitle>Rename project</DialogTitle>
          <input autoFocus aria-label="Name" />
        </DialogContent>
      </Dialog>
    )
    screen.getByRole('button', { name: 'Rename' }).focus()
    await userEvent.keyboard('{Enter}')
    expect(screen.getByRole('textbox')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'Rename' })).toHaveFocus())
  })

  test('also from a sheet without a trigger of its own', async () => {
    function AllChats() {
      const [open, setOpen] = useState(false)
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>All chats</button>
          <PageSheet open={open} onOpenChange={setOpen} title="Chats" closeLabel="Close">
            <input autoFocus aria-label="Search" />
          </PageSheet>
        </>
      )
    }
    render(<AllChats />)
    screen.getByRole('button', { name: 'All chats' }).focus()
    await userEvent.keyboard('{Enter}')
    await userEvent.keyboard('{Escape}')
    await vi.waitFor(() => expect(screen.getByRole('button', { name: 'All chats' })).toHaveFocus())
  })
})
