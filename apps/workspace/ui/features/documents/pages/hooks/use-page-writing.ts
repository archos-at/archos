'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useChannel } from '@/features/realtime/use-channel'
import { documentRoomChannel } from '../../hooks/use-document-room'
import { roomEventSchema, type RoomEvent } from '@/lib/annotations/room-types'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { PageHold, PageStanding, PageView } from '@/lib/pages/page-wire'
import { openingChanged } from '../../lib/page-openings'
import { changesOfPage, showChanges, type ShownChange } from '../lib/changed-blocks'
import { pageClient } from '../lib/page-client'
import { changesBetween, editsToTake } from '../lib/page-merge'
import { FROM_OTHERS } from '../lib/edit-origin'
import { pageOpened } from '../lib/open-pages'
import { PageSaver, type SavingState } from '../lib/page-saver'
import { PageText, pageContent, readPageSource } from '../lib/page-source'

const LOOK_AGAIN_MS = 20_000

const parseRoomEvent = (value: unknown): RoomEvent | null => {
  const parsed = roomEventSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}

export interface PageWriting {
  readonly saving: SavingState
  readonly standing: PageStanding
  readonly held: readonly PageHold[]
  readonly mayEdit: boolean
  readonly view: PageView
  readonly started: (editor: Editor) => void
  readonly changed: () => void
  readonly flush: () => Promise<void>
  readonly decide: (keep: boolean) => Promise<void>
  readonly refresh: () => Promise<void>
}

const blocksIn = (markdown: string): string[] => readPageSource(markdown).blocks.map(({ raw }) => raw)

function takeIntoEditor(editor: Editor, text: PageText, base: string, theirs: string): void {
  const source = readPageSource(theirs)
  const page = editor.schema.nodeFromJSON(pageContent(source))
  const { state } = editor
  const edits = editsToTake(
    blocksIn(base),
    text.blocksOf(state.doc),
    source.blocks.map(({ raw }) => raw)
  )
  text.remember(page, source)
  if (edits.length === 0) return
  const starts: number[] = []
  state.doc.forEach((_, offset) => starts.push(offset))
  const positionOf = (index: number): number => starts[index] ?? state.doc.content.size
  const { tr } = state
  for (const { from, to, blocks } of [...edits].reverse()) tr.replaceWith(positionOf(from), positionOf(to), blocks.map((index) => page.child(index)))
  if (tr.doc.childCount === 0) tr.insert(0, editor.schema.nodes.paragraph?.create() ?? [])
  editor.view.dispatch(tr.setMeta('addToHistory', false).setMeta(FROM_OTHERS, true))
}

/** What stood on the page before the agent wrote on it; null when it wrote the whole page, or nothing. */
export const textBeforeAgent = ({ standing, baseMarkdown }: Pick<PageView, 'standing' | 'baseMarkdown'>): string | null => (standing === 'agent_edit' && baseMarkdown?.trim() ? baseMarkdown : null)

function changesShown(editor: Editor, text: PageText, before: string): ShownChange[] {
  const source = readPageSource(before)
  const page = editor.schema.nodeFromJSON(pageContent(source))
  const compared = changesBetween(
    source.blocks.map(({ raw }) => raw),
    text.blocksOf(editor.state.doc)
  )
  return changesOfPage(page, editor.state.doc, compared)
}

export function usePageWriting(loaded: PageView): PageWriting {
  const [view, setView] = useState(loaded)
  const [saving, setSaving] = useState<SavingState>('saved')
  const editorRef = useRef<Editor | null>(null)
  const saverRef = useRef<PageSaver | null>(null)
  const [text] = useState(() => new PageText())
  const id = loaded.id

  const showStanding = useCallback(
    (page: PageView) => {
      const editor = editorRef.current
      if (!editor || editor.isDestroyed) return
      const before = textBeforeAgent(page)
      const changes = before === null ? [] : changesShown(editor, text, before)
      editor.view.dispatch(showChanges(editor.state, changes))
    },
    [text]
  )

  const load = useCallback(async (): Promise<PageView> => {
    const page = await pageClient.read(id)
    setView(page)
    return page
  }, [id])

  const started = useCallback(
    (editor: Editor) => {
      editorRef.current = editor
      text.remember(editor.state.doc, readPageSource(loaded.markdown))
      saverRef.current = new PageSaver(
        { markdown: loaded.markdown, contentHash: loaded.contentHash },
        {
          read: () => text.write(editor.state.doc),
          mergeIn: (base, theirs) => takeIntoEditor(editor, text, base, theirs),
          save: (markdown, ifMatch, { leaving }) => pageClient.save(id, markdown, ifMatch, { leaving }),
          load,
          onState: setSaving,
          onSaved: (saved) => setView((page) => ({ ...page, ...saved })),
        }
      )
      showStanding(loaded)
    },
    [id, load, loaded, showStanding, text]
  )

  const { standing, held, baseMarkdown, contentHash } = view
  useEffect(() => {
    showStanding(view)
    // The marks follow the standing and what others wrote, not each key the reader presses.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standing, baseMarkdown, contentHash, showStanding])

  const refresh = useCallback(async () => {
    const page = await load().catch(() => null)
    if (page) saverRef.current?.take(page)
  }, [load])

  const onEvent = useCallback((event: RoomEvent) => {
    if (event.kind === 'content.changed') void saverRef.current?.othersWrote(event.contentHash).catch(() => undefined)
  }, [])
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
    const leave = (): void => void saverRef.current?.flush({ leaving: true })
    window.addEventListener('pagehide', leave)
    return () => {
      window.removeEventListener('pagehide', leave)
      void saverRef.current?.stop().then(() => {
        openingChanged(id)
        notifyDocumentsChanged()
      })
    }
  }, [id])

  const decide = useCallback(
    async (keep: boolean) => {
      const saver = saverRef.current
      if (!saver) return
      await saver.flush()
      await pageClient.decide(id, keep, saver.contentHash)
      await refresh()
      openingChanged(id)
      notifyDocumentsChanged()
    },
    [id, refresh]
  )

  const changed = useCallback(() => saverRef.current?.changed(), [])
  const flush = useCallback(async () => void (await saverRef.current?.flush()), [])
  useEffect(() => pageOpened(id, { flush, refresh }), [id, flush, refresh])
  const refused = saving === 'refused'
  return useMemo(
    () => ({ saving, standing, held, mayEdit: view.mayEdit && !refused, view, started, changed, flush, decide, refresh }),
    [changed, decide, flush, held, refresh, refused, saving, standing, started, view]
  )
}
