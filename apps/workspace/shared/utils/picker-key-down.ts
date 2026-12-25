import type { KeyboardEvent } from 'react'

export interface PickerHandle {
  move: (delta: number) => void
  selectActive: () => boolean
}

export const isPickKey = (event: KeyboardEvent): boolean => event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)

/** The keys of a list that hangs on the composer's text: true once the key was the list's. */
export function pickerKeyDown(event: KeyboardEvent, picker: PickerHandle | null, actions: { dismiss: () => void; submit: () => void }): boolean {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    picker?.move(event.key === 'ArrowDown' ? 1 : -1)
    return true
  }
  if (isPickKey(event)) {
    event.preventDefault()
    if (picker?.selectActive()) return true
    actions.dismiss()
    if (event.key === 'Enter') actions.submit()
    return true
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    actions.dismiss()
    return true
  }
  return false
}
