import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { SHEET_SWIPE_PX, ViewerSheet, sheetGesture, type ViewerSheetSnap } from './viewer-sheet'

function renderSheet(
  snap: ViewerSheetSnap,
  handlers: { onSnapChange?: (s: ViewerSheetSnap) => void; onClose?: () => void } = {}
) {
  const onSnapChange = handlers.onSnapChange ?? vi.fn()
  const onClose = handlers.onClose ?? vi.fn()
  render(
    <ViewerSheet
      title="AW 38"
      subtitle="Wand · Erdgeschoss"
      closeLabel="Schließen"
      onClose={onClose}
      collapse={{
        snap,
        onSnapChange,
        expandLabel: 'Details einblenden',
        collapseLabel: 'Details ausblenden',
      }}
      footer={<button type="button">Isolieren</button>}
    >
      <p>Qto_WallBaseQuantities</p>
    </ViewerSheet>
  )
  return { onSnapChange, onClose }
}

describe('sheetGesture', () => {
  it.each([
    [0, 'peek', 'toggle'],
    [SHEET_SWIPE_PX - 1, 'full', 'toggle'],
    [-SHEET_SWIPE_PX, 'peek', 'expand'],
    [-120, 'full', 'none'],
    [SHEET_SWIPE_PX, 'full', 'collapse'],
    [SHEET_SWIPE_PX, 'peek', 'dismiss'],
    [90, 'peek', 'dismiss'],
  ] as const)('travel %s from %s -> %s', (travel, snap, expected) => {
    expect(sheetGesture(travel, snap)).toBe(expected)
  })

  it('a plain list sheet (no sizes) only ever dismisses, and a tap does nothing', () => {
    expect(sheetGesture(2, undefined)).toBe('none')
    expect(sheetGesture(60, undefined)).toBe('dismiss')
    expect(sheetGesture(-60, undefined)).toBe('none')
  })
})

describe('ViewerSheet', () => {
  it('a tap on the handle toggles between the two sizes', () => {
    const { onSnapChange } = renderSheet('peek')
    fireEvent.click(screen.getByRole('button', { name: 'Details einblenden' }))
    expect(onSnapChange).toHaveBeenCalledWith('full')
  })

  it('a swipe up expands, and does not also fire the tap that follows it', () => {
    const { onSnapChange } = renderSheet('peek')
    const handle = screen.getByRole('button', { name: 'Details einblenden' })
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 600 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 600 - SHEET_SWIPE_PX - 8 })
    fireEvent.click(handle)
    expect(onSnapChange).toHaveBeenCalledTimes(1)
    expect(onSnapChange).toHaveBeenCalledWith('full')
  })

  it('a swipe down from the peek dismisses the sheet', () => {
    const { onClose } = renderSheet('peek')
    const handle = screen.getByRole('button', { name: 'Details einblenden' })
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 600 })
    fireEvent.pointerUp(handle, { pointerId: 1, clientY: 600 + 80 })
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a cancelled gesture (the browser took the pointer) does nothing', () => {
    const { onClose, onSnapChange } = renderSheet('peek')
    const handle = screen.getByRole('button', { name: 'Details einblenden' })
    fireEvent.pointerDown(handle, { pointerId: 1, clientY: 600 })
    fireEvent.pointerMove(handle, { pointerId: 1, clientY: 700 })
    fireEvent.pointerCancel(handle, { pointerId: 1, clientY: 700 })
    expect(onClose).not.toHaveBeenCalled()
    expect(onSnapChange).not.toHaveBeenCalled()
  })
})
