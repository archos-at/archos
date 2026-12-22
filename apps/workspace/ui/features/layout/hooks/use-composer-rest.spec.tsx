import { useRef } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, test } from 'vitest'
import { composerMayRest, useComposerRest, type ComposerContents } from './use-composer-rest'

const EMPTY: ComposerContents = { chatStarted: true, message: '', holdsMaterial: false, saysSomething: false }

function Chat() {
  const card = useRef<HTMLDivElement>(null)
  const { resting, engage } = useComposerRest(card, EMPTY)
  return (
    <>
      <main>
        <button type="button">A source in the answer</button>
        <div ref={card} data-testid="card" data-resting={resting || undefined}>
          <textarea aria-label="Message" onFocus={engage} />
        </div>
      </main>
      <div role="dialog">
        <button type="button">High effort</button>
      </div>
    </>
  )
}

const resting = () => screen.getByTestId('card').hasAttribute('data-resting')

describe('composerMayRest', () => {
  test('only an empty composer under a running chat', () => {
    expect(composerMayRest(EMPTY)).toBe(true)
    expect(composerMayRest({ ...EMPTY, chatStarted: false })).toBe(false)
    expect(composerMayRest({ ...EMPTY, message: 'Und' })).toBe(false)
    expect(composerMayRest({ ...EMPTY, holdsMaterial: true })).toBe(false)
    expect(composerMayRest({ ...EMPTY, saysSomething: true })).toBe(false)
  })
})

describe('useComposerRest', () => {
  test('opens for the field and rests again once the reader goes back to the answer', () => {
    render(<Chat />)
    expect(resting()).toBe(true)
    fireEvent.focus(screen.getByLabelText('Message'))
    expect(resting()).toBe(false)
    fireEvent.click(screen.getByText('A source in the answer'))
    expect(resting()).toBe(true)
  })

  test('does not move under a finger that is still down', () => {
    render(<Chat />)
    fireEvent.focus(screen.getByLabelText('Message'))
    fireEvent.pointerDown(screen.getByText('A source in the answer'))
    expect(resting()).toBe(false)
    fireEvent.pointerCancel(screen.getByText('A source in the answer'))
    expect(resting()).toBe(true)
  })

  test('stays open while a sheet it opened is used, and while the field still has the focus', () => {
    render(<Chat />)
    const field = screen.getByLabelText('Message')
    fireEvent.focus(field)
    fireEvent.click(screen.getByText('High effort'))
    expect(resting()).toBe(false)
    field.focus()
    fireEvent.click(screen.getByText('A source in the answer'))
    expect(resting()).toBe(false)
  })
})
