'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useChannel } from '@/features/realtime/use-channel'
import { documentRoomChannel } from '../../hooks/use-document-room'
import { roomEventSchema, type RoomEvent } from '@/lib/annotations/room-types'
import type { PageHold, PageStanding, PageView } from '@/lib/pages/page-wire'
import { changesBetween, changesOfPage, revealFirstChange, showChanges, type ShownChange } from '../lib/changed-blocks'
import { textInEditor } from '../lib/editor-text'
import { openPageRead, pageOpened } from '../lib/open-pages'
import { PageRequestError, pageClient } from '../lib/page-client'
import { readPage, withUnsent } from '../lib/page-merge'
import { PageSaver, textAsLeft, type SavingState } from '../lib/page-saver'
import { PageText } from '../lib/page-source'
import { leftSending, sendsFor, takenOver, unsentTextOf, wasSent } from '../lib/unsent-pages'
import { keepUnsent } from '../lib/unsent-store'

const LOOK_AGAIN_MS = 20_000
const isGone = (error: unknown): boolean => error instanceof PageRequestError && (error.status === 403 || error.status === 404)

const parseRoomEvent = (value: unknown): RoomEvent | null => {
  const parsed = roomEventSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export interface PageWriting {
  readonly saving: SavingState
  readonly standing: PageStanding
  readonly held: readonly PageHold[]
  readonly mayEdit: boolean
  /** The server no longer has the page for this person: it lies in the bin, or is not shared with them any more. */
  readonly isAbsent: boolean
  readonly view: PageView
  /** The text the page opens with: what the server has and, on top of it, what never got there from here. */
  readonly opening: string
  readonly started: (editor: Editor) => void
  readonly changed: () => void
  readonly flush: () => Promise<void>
  readonly refresh: () => Promise<void>
  readonly markChangesSince: (before: string | null) => void
  readonly revealChange: () => void
}

function changesSince(editor: Editor, text: PageText, before: string): ShownChange[] {
  const { page, source } = readPage(before, editor.schema)
  const compared = changesBetween(
    source.blocks.map(({ raw }) => raw),
    text.blocksOf(editor.state.doc)
  )
  return changesOfPage(page, editor.state.doc, compared)
}

interface Shown {
  readonly state: (state: SavingState) => void
  readonly view: (change: (view: PageView) => PageView) => void
  readonly absent: (isAbsent: boolean) => void
}

function writingOf(loaded: PageView, show: Shown) {
  const { id, markdown, contentHash } = loaded
  const unsent = unsentTextOf(id)
  const opening = unsent ? withUnsent(unsent, markdown) : markdown
  const saver: PageSaver = new PageSaver(
    { markdown, contentHash },
    textAsLeft(opening),
    {
      save: (text, ifMatch, { leaving }) => pageClient.save(id, text, ifMatch, { leaving }),
      load: async () => {
        const askedAt = performance.now()
        const page = await pageClient.read(id).catch((error: unknown) => {
          if (isGone(error)) show.absent(true)
          throw error
        })
        const onTaken = (): void => {
          show.view(() => page)
          show.absent(false)
          openPageRead(id, page.title, askedAt)
        }
        return { markdown: page.markdown, contentHash: page.contentHash, isOnlyRead: !page.mayEdit, onTaken }
      },
      onState: (state) => {
        show.state(state)
        if (state === 'saved') wasSent(id, saver)
        if (state === 'refused') void saver.refresh({ afterRefusal: true }).catch(() => undefined)
      },
      onSaved: (saved) => show.view((page) => ({ ...page, ...saved, agentEdit: saved.contentHash === page.contentHash ? page.agentEdit : null })),
      keep: (text) => keepUnsent(id, 'text', text && { text }),
    },
    unsent?.sent
  )
  return { opening, saver, text: new PageText() }
}

export function usePageWriting(loaded: PageView): PageWriting {
  const [view, setView] = useState(loaded)
  const [saving, setSaving] = useState<SavingState>('saved')
  const [isAbsent, setAbsent] = useState(false)
  const [{ opening, saver, text }] = useState(() => writingOf(loaded, { state: setSaving, view: setView, absent: setAbsent }))
  const editorRef = useRef<Editor | null>(null)
  const typedEarly = useRef(false)
  const id = loaded.id

  const markChangesSince = useCallback(
    (before: string | null) => {
      const editor = editorRef.current
      if (!editor || editor.isDestroyed) return
      editor.view.dispatch(showChanges(editor.state, before === null ? [] : changesSince(editor, text, before)))
    },
    [text]
  )
  const revealChange = useCallback(() => {
    const editor = editorRef.current
    if (editor && !editor.isDestroyed) revealFirstChange(editor.view.dom)
  }, [])

  const started = useCallback(
    (editor: Editor) => {
      if (editorRef.current === editor) return
      editorRef.current = editor
      const { page, source } = readPage(opening, editor.schema)
      text.remember(typedEarly.current ? page : editor.state.doc, source)
      saver.writtenIn(textInEditor(editor, text), opening)
    },
    [opening, saver, text]
  )

  const refresh = useCallback(() => saver.refresh().catch(() => undefined), [saver])

  const onEvent = useCallback(
    (event: RoomEvent) => {
      if (event.kind === 'content.changed') void saver.othersWrote(event.contentHash).catch(() => undefined)
      if (event.kind === 'name.changed' || event.kind === 'standing.changed') void refresh()
    },
    [refresh, saver]
  )
  const { status } = useChannel<RoomEvent, Record<string, never>>(documentRoomChannel(id), { enabled: true, parse: parseRoomEvent, onEvent })
  const live = status === 'live'
  useEffect(() => {
    const look = (): void => {
      if (document.visibilityState === 'visible') void refresh()
    }
    document.addEventListener('visibilitychange', look)
    const timer = live ? null : window.setInterval(look, LOOK_AGAIN_MS)
    return () => {
      document.removeEventListener('visibilitychange', look)
      if (timer !== null) window.clearInterval(timer)
    }
  }, [live, refresh])

  useEffect(() => {
    sendsFor(id, saver)
    takenOver(id, saver)
    const editor = editorRef.current
    if (editor && !editor.isDestroyed) saver.writtenIn(textInEditor(editor, text), saver.written)
    else saver.compare()
    return () => void leftSending(id, saver)
  }, [id, saver, text])

  const changed = useCallback(() => {
    if (!editorRef.current) typedEarly.current = true
    saver.changed()
  }, [saver])
  const flush = useCallback(() => saver.flush(), [saver])
  const typed = useCallback(() => ({ text: saver.written }), [saver])
  useEffect(() => pageOpened(id, { flush, refresh, typed }), [id, flush, refresh, typed])
  const refused = saving === 'refused'
  const { standing, held } = view
  return useMemo(
    () => ({ saving, standing, held, mayEdit: view.mayEdit && !refused, isAbsent, view, opening, started, changed, flush, refresh, markChangesSince, revealChange }),
    [changed, flush, held, isAbsent, markChangesSince, opening, refresh, refused, revealChange, saving, standing, started, view]
  )
}
