'use client'

import { useEffect, useRef, useState } from 'react'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { PageView } from '@/lib/pages/page-wire'
import { NameSaver } from '../lib/name-saver'
import { pageOpened } from '../lib/open-pages'
import { pageClient } from '../lib/page-client'

export interface PageName {
  readonly title: string
  readonly isSaved: boolean
  readonly type: (name: string) => void
  readonly rename: (name: string) => Promise<string>
}

export function usePageName({ id, title: loaded }: Pick<PageView, 'id' | 'title'>, onFailed: () => void): PageName {
  const [title, setTitle] = useState(loaded)
  const [isSaved, setIsSaved] = useState(true)
  const failed = useRef(onFailed)
  useEffect(() => {
    failed.current = onFailed
  })
  const [saver] = useState(
    () =>
      new NameSaver(loaded, {
        save: (name) => pageClient.rename(id, name),
        onNamed: (name) => {
          setTitle(name)
          notifyDocumentsChanged()
        },
        onFailed: () => failed.current(),
        onState: setIsSaved,
      })
  )
  useEffect(() => {
    const flush = (): Promise<void> => saver.flush()
    const leave = (): void => void saver.flush({ leaving: true })
    const closed = pageOpened(id, { flush })
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      closed()
      void flush()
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
  return { title, isSaved, ...write }
}
