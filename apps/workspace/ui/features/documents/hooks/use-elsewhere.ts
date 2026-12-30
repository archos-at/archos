'use client'

import { useMemo, useState } from 'react'
import type { OtherProject } from '@/lib/projects/belongs-elsewhere-types'
import { uploadPhase } from '../lib/upload-progress'
import type { TrackedFile } from '../types'
import type { MoveToPlace } from './use-copy-run'

export interface FilesElsewhere {
  project: OtherProject
  files: TrackedFile[]
}

export interface Elsewhere {
  groups: FilesElsewhere[]
  moving: string | null
  move: (group: FilesElsewhere) => Promise<void>
  leave: (group: FilesElsewhere) => void
}

const staysKey = ({ files: [file], project }: FilesElsewhere): string => `files.stays-here:${file.collectionName ?? ''}:${project.projectId}`

function hasStayed(group: FilesElsewhere): boolean {
  try {
    return window.localStorage.getItem(staysKey(group)) === '1'
  } catch {
    return false
  }
}

function rememberStay(group: FilesElsewhere): void {
  try {
    window.localStorage.setItem(staysKey(group), '1')
  } catch {
    return
  }
}

const isFiled = (file: TrackedFile): boolean => ['processing', 'ready', 'stored'].includes(uploadPhase(file))

/** The uploads that seem to belong to another project. Who once left files of that project here is not asked about them again. */
export function useElsewhere(files: readonly TrackedFile[], onMove: MoveToPlace | undefined, onDismiss: ((ids: string[]) => void) | undefined): Elsewhere {
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set())
  const [moving, setMoving] = useState<string | null>(null)
  const groups = useMemo(() => {
    const byProject = new Map<string, FilesElsewhere>()
    for (const file of onMove ? files : []) {
      if (!file.mayBelongTo || !file.serverFileId || !isFiled(file)) continue
      const group = byProject.get(file.mayBelongTo.projectId) ?? { project: file.mayBelongTo, files: [] }
      group.files.push(file)
      byProject.set(file.mayBelongTo.projectId, group)
    }
    return [...byProject.values()].filter((group) => !left.has(staysKey(group)) && !hasStayed(group))
  }, [files, onMove, left])

  const move = async ({ project, files: meant }: FilesElsewhere): Promise<void> => {
    if (!onMove || moving) return
    setMoving(project.projectId)
    try {
      const moved = await onMove(meant.flatMap(({ serverFileId }) => serverFileId ?? []), { target: { scope: 'project', projectId: project.projectId }, shelfName: project.projectName })
      const gone = meant.filter(({ serverFileId }) => serverFileId && moved.has(serverFileId))
      if (gone.length > 0) onDismiss?.(gone.map(({ id }) => id))
    } finally {
      setMoving(null)
    }
  }
  const leave = (group: FilesElsewhere): void => {
    rememberStay(group)
    setLeft((before) => new Set([...before, staysKey(group)]))
  }
  return { groups, moving, move, leave }
}
