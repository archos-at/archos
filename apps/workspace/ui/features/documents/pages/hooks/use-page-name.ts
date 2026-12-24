'use client'

import { useEffect, useRef, useState } from 'react'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { PageView } from '@/lib/pages/page-wire'
import { NameSaver, type NameState } from '../lib/name-saver'
import { openPageRefreshed, pageOpened } from '../lib/open-pages'
import { pageClient } from '../lib/page-client'
import { leftSending, sendsFor, takenOver, unsentNameOf, wasSent } from '../lib/unsent-pages'
import { keepUnsent } from '../lib/unsent-store'

export interface PageName {
  readonly title: string
  readonly saving: NameState
  readonly type: (name: string) => void
  readonly rename: (name: string) => Promise<string>
}

export function usePageName({ id, title: loaded }: Pick<PageView, 'id' | 'title'>, onFailed: () => void): PageName {
  const [title, setTitle] = useState(() => unsentNameOf(id) ?? loaded)
  const [saving, setSaving] = useState<NameState>('saved')
  const failed = useRef(onFailed)
  useEffect(() => {
    failed.current = onFailed
  })
  const [saver] = useState(() => {
    const made: NameSaver = new NameSaver(loaded, {
      save: (name) => pageClient.rename(id, name),
      onNamed: (name) => {
        setTitle(name)
        notifyDocumentsChanged()
      },
      onFailed: () => failed.current(),
      onState: (state) => {
        setSaving(state)
        if (state === 'saved') wasSent(id, made)
      },
      keep: (name) => keepUnsent(id, 'name', name === null ? null : { name }),
      readAgain: () => void openPageRefreshed(id),
    })
    return made
  })
  useEffect(() => {
    sendsFor(id, saver)
    const unsent = unsentNameOf(id)
    if (unsent !== null && saver.unsent === null) saver.type(unsent)
    takenOver(id, saver)
    const closed = pageOpened(id, {
      flush: () => saver.flush(),
      typed: () => ({ title: saver.name }),
      named: (name) => saver.isNamed(name),
      titleRead: (name, askedAt) => saver.isNamed(name, { readAt: askedAt }),
    })
    return () => {
      closed()
      void leftSending(id, saver)
    }
  }, [id, saver])
  const [write] = useState(() => ({
    type: (name: string) => saver.type(name),
    rename: async (name: string) => {
      saver.type(name)
      await saver.flush()
      return saver.name
    },
  }))
  return { title, saving, ...write }
}
