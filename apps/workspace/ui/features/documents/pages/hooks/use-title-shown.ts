'use client'

import { useEffect } from 'react'
import { titleNoLongerShown, titleShown } from '../lib/shown-titles'
import type { PageName } from './use-page-name'

/** Tells what stands beside the page its title with every letter. */
export function useTitleShown(documentId: string, { title, type }: PageName): (typed: string) => void {
  useEffect(() => titleShown(documentId, title), [documentId, title])
  useEffect(() => () => titleNoLongerShown(documentId), [documentId])
  return (typed) => {
    type(typed)
    titleShown(documentId, typed || title)
  }
}
