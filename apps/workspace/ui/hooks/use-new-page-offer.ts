'use client'

import { useEffect } from 'react'
import { create } from 'zustand'

export interface NewPage {
  creating: boolean
  /** Into the folder that is open, or into the one named. Answers whether a page came of it. */
  create: (intoFolderId?: string | null) => Promise<boolean>
}

interface NewPageOffers {
  /** Null where the open folder may only be read, undefined while no files are on screen. */
  files: NewPage | null | undefined
  project: NewPage | null
}

const useNewPageOffers = create<NewPageOffers>()(() => ({ files: undefined, project: null }))

/** Where a page goes for a control that stands outside of the files: the open folder, else the root of the project around it. */
export function useNewPageOffer(): NewPage | null {
  return useNewPageOffers(({ files, project }) => (files === undefined ? project : files))
}

export function useOfferNewPageInFiles(files: NewPage | null): void {
  useEffect(() => useNewPageOffers.setState({ files }), [files])
  useEffect(() => () => useNewPageOffers.setState({ files: undefined }), [])
}

export function useOfferNewPageInProject(project: NewPage | null): void {
  useEffect(() => useNewPageOffers.setState({ project }), [project])
  useEffect(() => () => useNewPageOffers.setState({ project: null }), [])
}
