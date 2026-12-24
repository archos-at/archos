import { useState } from 'react'

interface Typed {
  readonly text: string
  readonly value: string
  readonly isStored: boolean
}

export interface FieldText {
  readonly text: string
  readonly typed: (text: string, value?: string) => void
  readonly left: () => void
}

const asWritten = (value: string): string => value

/** The words of a field inside a block: the ones just typed until the page has them, so the caret stays where it is. */
export function useFieldText(value: string, read: (value: string) => string = asWritten): FieldText {
  const [typed, setTyped] = useState<Typed | null>(null)
  if (typed && !typed.isStored && typed.value === value) setTyped({ ...typed, isStored: true })
  const isShown = typed !== null && (!typed.isStored || typed.value === value)
  return {
    text: isShown ? typed.text : read(value),
    typed: (text, stored = text) => setTyped({ text, value: stored, isStored: false }),
    left: () => setTyped(null),
  }
}
