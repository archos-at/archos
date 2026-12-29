import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@/test-utils'
import { FileDropOverlay, useWindowDragGuard } from './file-drop-overlay'

const dragEventOn = (type: string, types: string[]) => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: { types, dropEffect: 'copy' } })
  return event as DragEvent
}

describe('useWindowDragGuard', () => {
  it('keeps the browser from opening a desktop file dropped outside every zone, and says „no drop"', () => {
    renderHook(() => useWindowDragGuard())
    const over = dragEventOn('dragover', ['Files'])
    const drop = dragEventOn('drop', ['Files'])

    window.dispatchEvent(over)
    window.dispatchEvent(drop)

    expect(over.defaultPrevented).toBe(true)
    expect(over.dataTransfer?.dropEffect).toBe('none')
    expect(drop.defaultPrevented).toBe(true)
  })

  it('leaves a drag that started in the page alone: text into a field, a document between two tiles', () => {
    renderHook(() => useWindowDragGuard())
    const over = dragEventOn('dragover', ['application/x-document-id'])
    const drop = dragEventOn('drop', ['text/plain'])

    window.dispatchEvent(over)
    window.dispatchEvent(drop)

    expect(over.defaultPrevented).toBe(false)
    expect(over.dataTransfer?.dropEffect).toBe('copy')
    expect(drop.defaultPrevented).toBe(false)
  })
})

describe('FileDropOverlay', () => {
  it('leaves the folders under it sharp to aim at, and keeps its words on their own ground', () => {
    render(<FileDropOverlay show isUnsupported={false} uploadLabel="Drop here" unsupportedLabel="No" testId="drop" />)
    expect(screen.getByTestId('drop').className).not.toContain('backdrop-blur')
    expect(screen.getByText('Drop here').parentElement).toHaveClass('bg-sheet')
  })
})
