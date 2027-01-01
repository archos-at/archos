import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderHook } from '@/test-utils'
import { namedWhenPasted, usePasteFiles } from './use-paste-files'

const AT = new Date(2026, 11, 30, 9, 5, 7)
const picture = (name: string) => new File(['x'], name, { type: 'image/png' })

function paste(target: EventTarget, files: File[]): Event {
  const event = new Event('paste', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', {
    value: { files, items: files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })), types: ['Files'], getData: () => '' },
  })
  target.dispatchEvent(event)
  return event
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('namedWhenPasted', () => {
  it('names a copied picture after the moment, and keeps the name of a copied file', () => {
    const files = namedWhenPasted([picture('image.png'), picture('Fassade.png'), picture('image.png')], (when) => `Bild ${when}`, AT)
    expect(files.map(({ name }) => name)).toEqual(['Bild 2026-12-30 09-05-07.png', 'Fassade.png', 'Bild 2026-12-30 09-05-07 (2).png'])
  })
})

describe('usePasteFiles', () => {
  it('takes pasted files anywhere on the page', () => {
    const take = vi.fn()
    renderHook(() => usePasteFiles(take))
    expect(paste(document.body, [picture('Fassade.png')]).defaultPrevented).toBe(true)
    expect(take).toHaveBeenCalledWith([expect.objectContaining({ name: 'Fassade.png' })])
  })

  it('leaves a paste into a text field, into a dialog and without files alone', () => {
    const take = vi.fn()
    renderHook(() => usePasteFiles(take))
    const field = document.body.appendChild(document.createElement('input'))
    paste(field, [picture('Fassade.png')])
    paste(document.body, [])
    const dialog = document.body.appendChild(document.createElement('div'))
    dialog.setAttribute('role', 'dialog')
    paste(document.body, [picture('Fassade.png')])
    expect(take).not.toHaveBeenCalled()
  })
})
