'use client'

import { openBeside } from '@/components/shell/inside-program'
import { useCallback, useMemo, useState, type JSX, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { expectFocusBack } from '@/features/chat/cited-source'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { CitationsContext, type CitationsOfPage } from '../blocks/citation-context'
import { useCitedSources } from '../hooks/use-cited-sources'
import { useNumberTaps } from '../hooks/use-number-taps'
import { citationNumbersOf, firstCitationAt } from '../lib/citation-numbers'
import { changeCitation, placeCitation } from '../lib/citation-place'
import { sourcesOfPage, type PageSource } from '../lib/cited-documents'
import { viewerOf } from '../lib/cited-viewer'
import { citationKey, citationOfElement } from '../lib/page-citations'
import { CitationForm, type CitationFormStart } from './citation-form'
import type { ShownViewer } from './cited-source-viewer'
import { useBesidePage } from './page-sheet'
import { PageSources } from './page-sources'

const CitedSourceViewer = dynamic(() => import('./cited-source-viewer').then((module) => module.CitedSourceViewer), { ssr: false })

interface Opened {
  readonly source: PageSource
  readonly viewer: ShownViewer
  readonly from: HTMLElement | null
}

interface Editing extends CitationFormStart {
  readonly at: () => number | undefined
  readonly marker: HTMLElement
}

const PULSE = 'animate-citation-pulse'

function showInText(editor: Editor, key: string, byKeyboard: boolean): void {
  const place = firstCitationAt(editor.state.doc, key)
  const element = place === null ? null : editor.view.nodeDOM(place)
  const marker = element instanceof HTMLElement ? element.querySelector('button') : null
  if (!marker) return
  marker.scrollIntoView({ block: 'center' })
  if (byKeyboard) marker.focus({ preventScroll: true })
  marker.classList.add(PULSE)
  marker.addEventListener('animationend', () => marker.classList.remove(PULSE), { once: true })
}

const caretOf = (editor: Editor): DOMRect => {
  const { left, top, bottom } = editor.view.coordsAtPos(editor.state.selection.to)
  return new DOMRect(left, top, 0, bottom - top)
}

/** The sources of a page: what its markers show, the list at its foot, the source that is open and the one being added or changed. */
export function PageCitations({ editor, page, isAdding, onAdded, children }: { editor: Editor; page: PageView; isAdding: boolean; onAdded: () => void; children: ReactNode }): JSX.Element {
  const { cited } = useEditorState({ editor, selector: ({ editor: current }) => citationNumbersOf(current.state), equalityFn: Object.is })
  const answered = useCitedSources(page.id, page.contentHash, cited)
  const sources = useMemo(() => sourcesOfPage(cited, answered), [cited, answered])
  const beside = useBesidePage()
  useNumberTaps(editor)
  const [opened, setOpened] = useState<Opened | null>(null)
  const [editing, setEditing] = useState<Editing | null>(null)

  const open = useCallback(
    (key: string, from: HTMLElement | null) => {
      const source = sources.byKey.get(key)
      const viewer = source && viewerOf(source)
      if (!viewer) return
      if (viewer.kind === 'address') window.open(viewer.url, '_blank', 'noopener,noreferrer')
      else if (viewer.kind === 'place') openBeside(viewer.href)
      else setOpened({ source, viewer, from })
    },
    [sources]
  )
  const close = (): void => {
    const from = opened?.from
    setOpened(null)
    if (!from?.isConnected) return
    expectFocusBack(from)
    from.focus({ preventScroll: true })
  }
  const edit = useCallback<CitationsOfPage['edit']>(
    (at, marker) => {
      const place = at()
      const node = place === undefined ? null : editor.state.doc.nodeAt(place)
      const citation = node && citationOfElement(node)
      if (citation) setEditing({ at, marker, citation, source: sources.byKey.get(citationKey(citation)) })
    },
    [editor, sources]
  )
  const context = useMemo((): CitationsOfPage => ({ sources, open, edit }), [sources, open, edit])

  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => (editing ? editing.marker.getBoundingClientRect() : caretOf(editor)) } }), [editing, editor])
  const leaveForm = (): void => {
    setEditing(null)
    if (isAdding) onAdded()
  }

  return (
    <>
      <CitationsContext.Provider value={context}>
        <div className={cn(sources.documents.length > 0 && '[&_.ProseMirror]:pb-12')}>{children}</div>
      </CitationsContext.Provider>
      <PageSources sources={sources} onOpen={open} onShow={(key, byKeyboard) => showInText(editor, key, byKeyboard)} />
      {opened && (
        <CitedSourceViewer
          key={opened.source.key}
          source={opened.source}
          viewer={opened.viewer}
          beside={beside}
          returnFocusTo={opened.from}
          onClose={close}
        />
      )}
      {(isAdding || editing) && (
        <CitationForm
          anchor={anchor}
          page={page}
          start={editing}
          onDone={(citation) => {
            leaveForm()
            if (editing) changeCitation(editor, editing.at(), citation)
            else placeCitation(editor, citation)
          }}
          onLeave={() => {
            leaveForm()
            editor.view.focus()
          }}
        />
      )}
    </>
  )
}
