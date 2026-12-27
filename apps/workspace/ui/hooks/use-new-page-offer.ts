'use client'

import { useEffect } from 'react'
import { create } from 'zustand'

export interface NewPageAsked {
  /** Left out, the folder that is open; null for the root. */
  readonly folderId?: string | null
  readonly title?: string
}

export interface NewPage {
  creating: boolean
  create: (asked?: NewPageAsked) => Promise<boolean>
}

interface NewPageOffers {
  /** Null where the open folder may only be read, undefined while no files are on screen. */
  files: NewPage | null | undefined
  project: NewPage | null
  projectId: string | null
  own: NewPage | null
}

const useNewPageOffers = create<NewPageOffers>()(() => ({ files: undefined, project: null, projectId: null, own: null }))

/** Where a page goes for a control that stands outside of the files: the open folder, else the project around it, else the person's own files. */
export function useNewPageOffer(): NewPage | null {
  return useNewPageOffers(({ files, project, own }) => (files === undefined ? (project ?? own) : files))
}

export function useOfferNewPageInFiles(files: NewPage | null): void {
  useEffect(() => useNewPageOffers.setState({ files }), [files])
  useEffect(() => () => useNewPageOffers.setState({ files: undefined }), [])
}

export function useMayStartPageIn(projectId: string | null): boolean {
  return useNewPageOffers((offers) => projectId !== null && offers.project !== null && offers.projectId === projectId)
}

export function useOfferNewPageInProject(project: NewPage | null, projectId: string | null = null): void {
  useEffect(() => useNewPageOffers.setState({ project, projectId }), [project, projectId])
  useEffect(() => () => useNewPageOffers.setState({ project: null, projectId: null }), [])
}

export function useOfferNewPageInOwnFiles(own: NewPage | null): void {
  useEffect(() => useNewPageOffers.setState({ own }), [own])
  useEffect(() => () => useNewPageOffers.setState({ own: null }), [])
}
