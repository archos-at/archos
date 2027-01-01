'use client'

import { useState } from 'react'
import { ApiRequestError } from '@/adapters/api/api-error'
import { HOLDS_PROJECTS, type HeldProjects } from '@/lib/file-server/wire'

export interface WholeFolder {
  folder: string
  project: { id: string; name: string; isNew: boolean }
  held: HeldProjects
}

export type Answer = 'open' | 'look-inside' | 'leave'

export interface AskingWholeFolder {
  asked: WholeFolder | null
  ask: (about: WholeFolder) => Promise<Answer>
  answer: (answer: Answer) => void
}

/** What a refused link would have opened; `null` where it was refused for another reason. */
export function heldIn(error: unknown): HeldProjects | null {
  if (!(error instanceof ApiRequestError) || error.reason !== HOLDS_PROJECTS) return null
  const { folders, files, names } = (error.details ?? {}) as Partial<HeldProjects>
  return { folders: folders ?? 0, files: files ?? null, names: names ?? [] }
}

/** The one question before a folder of many projects is opened to one of them. */
export function useWholeFolder(): AskingWholeFolder {
  const [open, setOpen] = useState<{ about: WholeFolder; settle: (answer: Answer) => void } | null>(null)
  return {
    asked: open?.about ?? null,
    ask: (about) => new Promise((settle) => setOpen({ about, settle })),
    answer: (answer) => {
      open?.settle(answer)
      setOpen((now) => (now === open ? null : now))
    },
  }
}
