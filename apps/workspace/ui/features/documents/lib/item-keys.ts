interface PressedKey {
  key: string
  altKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
}

/** What a key asks of the file or folder it is pressed on. A keyboard without a delete key deletes with the command key held. */
export function itemKeyAction({ key, altKey, ctrlKey, metaKey, shiftKey }: PressedKey): 'rename' | 'delete' | null {
  if (altKey || ctrlKey || shiftKey) return null
  if (metaKey) return key === 'Backspace' ? 'delete' : null
  if (key === 'F2') return 'rename'
  return key === 'Delete' ? 'delete' : null
}
