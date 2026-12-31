import { useMemo } from 'react'
import { create } from 'zustand'
import { EMPTY_REVISION_LINKS, type RevisionLinks, type RevisionRef } from '@/lib/documents/revision-links'
import type { FileItem } from '../file-types'

interface Followed {
  readonly older: RevisionRef
  readonly newer: RevisionRef
}

const useFollowedStore = create<{ readonly followed: readonly Followed[] }>(() => ({ followed: [] }))

/** The document service names the older state of a document only once it has read it; until then the view knows it from here. */
export const noteFollowed = (older: RevisionRef, newer: RevisionRef): void => useFollowedStore.setState(({ followed }) => ({ followed: [...followed.filter((known) => known.newer.id !== newer.id), { older, newer }] }))

function linksUntilRead(file: FileItem, followed: readonly Followed[]): RevisionLinks | null {
  const links = file.revision ?? EMPTY_REVISION_LINKS
  const before = followed.find(({ newer }) => newer.id === file.id)
  const after = followed.find(({ older }) => older.id === file.id)
  if (before && links.supersedes.length === 0) return { ...links, supersedes: [before.older] }
  if (after && !links.supersededBy) return { ...links, supersededBy: after.newer }
  return null
}

export function useWithFollowed<File extends FileItem>(file: File): File {
  const followed = useFollowedStore((state) => state.followed)
  return useMemo(() => {
    const revision = linksUntilRead(file, followed)
    return revision ? { ...file, revision } : file
  }, [file, followed])
}
