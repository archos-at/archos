'use client'

import { createContext, useContext } from 'react'
import { NO_SOURCES, type PageSources } from '../lib/cited-documents'

export interface CitationsOfPage {
  readonly sources: PageSources
  readonly open: (key: string, from: HTMLElement | null) => void
  /** Changes the citation that stands at this place now, in a field beside its marker. */
  readonly edit: (at: () => number | undefined, marker: HTMLElement) => void
}

const NONE: CitationsOfPage = { sources: NO_SOURCES, open: () => undefined, edit: () => undefined }

export const CitationsContext = createContext<CitationsOfPage>(NONE)

export const useCitationsOfPage = (): CitationsOfPage => useContext(CitationsContext)
