'use client'

import { useRouter } from 'next/navigation'
import { useCadEvents } from '../hooks/use-cad-events'

/** The page was drawn before the model opened or closed: it is drawn again when that changes. */
export function OpenModelWatch(): null {
  const { refresh } = useRouter()
  useCadEvents((event) => {
    if (event.kind === 'cad.connection') refresh()
  }, refresh)
  return null
}
