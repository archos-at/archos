'use client'

import { useRef, useState, type RefObject } from 'react'
import { useDebouncedValue } from '@/hooks/use-debounced-value'
import { MAX_CONNECTOR_URL, MAX_DIRECTORY_QUERY } from '@/lib/connectors/wire'
import { typedAddress } from '../lib/full-address'
import { useConnectorDirectory, type ConnectorDirectorySearch } from './use-connector-directory'

const TYPING_PAUSE_MS = 250

export interface StoreSearch extends ConnectorDirectorySearch {
  text: string
  type: (text: string) => void
  /** Set where the text is an address to connect to and not a name to look for. */
  address: string | null
  searching: boolean
  /** How far the results were scrolled, for the way back to them. */
  scrolledTo: RefObject<number>
}

const queryOf = (text: string): string => text.slice(0, MAX_DIRECTORY_QUERY).trim()

/** Outlives the list it fills, so that a look at one service does not lose the place among the others. */
export function useStoreSearch(active: boolean): StoreSearch {
  const [text, setText] = useState('')
  const typed = text.trim()
  const settled = useDebouncedValue(typed, TYPING_PAUSE_MS)
  const address = typedAddress(typed)
  const asksDirectory = active && !address && !typedAddress(settled)
  const directory = useConnectorDirectory(asksDirectory ? queryOf(settled) : null)
  const scrolledTo = useRef(0)

  return {
    ...directory,
    text,
    type: (next) => setText(next.slice(0, MAX_CONNECTOR_URL)),
    address,
    searching: !address && !directory.failed && directory.found?.query !== queryOf(typed),
    scrolledTo,
  }
}
