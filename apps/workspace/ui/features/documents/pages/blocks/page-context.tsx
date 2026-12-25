'use client'

import { createContext, useContext } from 'react'
import { documentIdIn } from '../lib/page-elements'

export interface PageSurroundings {
  readonly documentId: string
  readonly projectId: string | null
  readonly titles: ReadonlyMap<string, string>
  readonly icons: ReadonlyMap<string, string>
  readonly known: boolean
  readonly openDocument: (href: string) => void
}

const ALONE: PageSurroundings = { documentId: '', projectId: null, titles: new Map(), icons: new Map(), known: false, openDocument: () => undefined }

export const PageSurroundingsContext = createContext<PageSurroundings>(ALONE)

export const usePageSurroundings = (): PageSurroundings => useContext(PageSurroundingsContext)

/** Uploads files beside the page and puts the first of them where one of that name is awaited. */
export type BringFiles = (files: File[], awaited: string) => Promise<void>
export const BringFilesContext = createContext<BringFiles>(async () => undefined)

export function useDocumentIcon(href: string): string | null {
  const { icons } = usePageSurroundings()
  return icons.get(documentIdIn(href) ?? '') ?? null
}

export function useDocumentTitle(href: string, label: string): string {
  const { titles } = usePageSurroundings()
  return titles.get(documentIdIn(href) ?? '') ?? label
}
