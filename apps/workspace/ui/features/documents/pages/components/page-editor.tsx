'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type { Range } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { toast } from 'sonner'
import { useNewPage } from '../../hooks/use-new-page'
import type { PassageMarks } from '../../hooks/use-passage-marks'
import type { CitedPlace } from '../../lib/cited-place'
import { createMenuController, type MenuController } from '@/components/ui/menu'
import { createTriggerMenuController } from '@/components/ui/trigger-menu'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { BringFilesContext, type BringFiles } from '../blocks/page-context'
import { roomForBar } from '../hooks/use-caret-in-view'
import type { PageWriting } from '../hooks/use-page-writing'
import { awaitedPlace } from '../lib/awaited-file'
import { selectedRun } from '../lib/block-selection'
import { isFromOthers } from '../lib/edit-origin'
import { pageClient } from '../lib/page-client'
import { holdPlace, putMadePage, type HeldPlace } from '../lib/made-page'
import type { BlockHost, InsertAs } from '../lib/page-blocks'
import { pageExtensions, type PlaceholderKind } from '../lib/page-extensions'
import { followLink } from '../lib/page-links'
import { hrefOfDocument, shelfOfPage } from '../lib/page-place'
import { pageContent, readPageSource } from '../lib/page-source'
import { leavesTop, writeAtStart, type CaretBeside } from '../lib/page-top'
import { focusInPlace } from '../lib/still-focus'
import type { StarterMoves } from '../lib/starter-in-text'
import type { TitleRestMoves } from '../lib/title-rest'
import { toggleMemoryOf } from '../lib/toggle-memory'
import { PAGE_GUTTER, PAGE_SURFACE } from '../lib/page-surface'
import { isPicture, pictureLoaded, pictureSource, uploadBesidePage } from '../lib/page-upload'
import { openSketch } from '../lib/open-sketch'
import { bringFiles, placeAtCaret, type FileHost } from '../lib/page-uploads'
import { BlockActions } from './block-actions'
import { BlockSurface, type OpenMenuAt } from './block-surface'
import { CaretMenu } from './caret-menu'
import { PhoneBar } from './phone-bar'
import { CitedPassage } from './cited-passage'
import { PageCitations } from './page-citations'
import { PageThreads } from './page-threads'
import { LinkBar } from './link-bar'
import { PageSketch } from './page-sketch'
import { PageStarters } from './page-starters'
import { SelectionToolbar } from './selection-toolbar'
import { TableControls } from './table-controls'
import { TableSurface } from './table-surface'

const PICTURES = 'image/png,image/jpeg,image/webp,image/gif'
const HINTS = { page: 'placeholder', line: 'lineHint', heading: 'headingHint', toggle: 'toggleHint' } as const satisfies Record<PlaceholderKind, string>

export interface PageDiscussion {
  readonly marks: PassageMarks | null
  readonly markLinkBase: string | null
  readonly onAsk: ((passage: { text: string }) => void) | null
  readonly cited: CitedPlace | null
}

export const NO_DISCUSSION: PageDiscussion = { marks: null, markLinkBase: null, onAsk: null, cited: null }

export interface PageEditorHandle {
  readonly writeAtStart: (carried: string, caret?: CaretBeside) => void
}

export function PageEditor({
  page,
  writing,
  discussion: { marks, markLinkBase, onAsk, cited },
  openDocument,
  onReady,
  onLeaveTop,
  titleRest,
  starter,
}: {
  page: PageView
  writing: PageWriting
  discussion: PageDiscussion
  openDocument: (href: string) => void
  onReady: (handle: PageEditorHandle) => void
  onLeaveTop: () => void
  titleRest: TitleRestMoves
  starter: StarterMoves
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [caretMenu] = useState(createTriggerMenuController)
  const [room] = useState(roomForBar)
  const [insertAs, setInsertAs] = useState<InsertAs>('link')
  const [blockMenu] = useState<MenuController>(() => createMenuController())
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isCiting, setIsCiting] = useState(false)
  const pictures = useRef<HTMLInputElement>(null)
  const upload = async (file: File): ReturnType<FileHost['upload']> => {
    const { id, name } = await uploadBesidePage(page, file)
    if (!isPicture(file)) return { type: 'fileCard', attrs: { href: hrefOfDocument(page, id), label: name } }
    const src = pictureSource(id)
    await pictureLoaded(src)
    return { type: 'image', attrs: { src } }
  }
  const latest = useRef({ t, writing, onLeaveTop, titleRest, starter, openDocument, upload, openBlockMenu: (): boolean => false })

  const [setup] = useState(() => ({
    content: pageContent(readPageSource(page.markdown)),
    extensions: pageExtensions({
      placeholder: (kind) => latest.current.t(HINTS[kind]),
      taskLabel: (text) => text.trim() || latest.current.t('blocks.taskList.name'),
      openBlockMenu: () => latest.current.openBlockMenu(),
      files: {
        upload: (file) => latest.current.upload(file),
        onFailed: ({ name }) => void toast.error(latest.current.t('image.failed', { name })),
        onLeftBehind: ([first, ...others]) =>
          void toast.warning(others.length === 0 ? latest.current.t('image.leftBehind.one', { name: first?.name ?? '' }) : latest.current.t('image.leftBehind.other', { count: others.length + 1 })),
        waiting: (name) => latest.current.t('image.uploading', { name }),
      },
      onPicturesLeftOut: (count) => void toast.warning(count === 1 ? latest.current.t('image.leftOut.one') : latest.current.t('image.leftOut.other', { count })),
      titleRest: {
        onReturned: (rest) => latest.current.titleRest.onReturned(rest),
        onTakenAgain: (rest) => latest.current.titleRest.onTakenAgain(rest),
      },
      starter: {
        onStarted: (title) => latest.current.starter.onStarted(title),
        onTakenBack: () => latest.current.starter.onTakenBack(),
      },
      toggleMemory: toggleMemoryOf(page.id),
    }),
  }))
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editable: writing.mayEdit,
    enableContentCheck: true,
    ...setup,
    editorProps: {
      ...room,
      handleKeyDown: (view, event) => {
        const isLeaving = leavesTop(view, event)
        if (isLeaving) latest.current.onLeaveTop()
        return isLeaving
      },
      handleDOMEvents: { click: (view, event) => followLink(view, event, latest.current.openDocument) },
      attributes: { class: cn(PAGE_SURFACE, PAGE_GUTTER), role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('body'), 'data-testid': 'page-body' },
    },
    onCreate: ({ editor: created }) => focusInPlace(created.view.dom),
    onUpdate: ({ transaction }) => {
      if (!isFromOthers(transaction)) latest.current.writing.changed()
    },
  })

  const bringAwaited = useCallback<BringFiles>(
    async (files, awaited) => {
      const place = editor && awaitedPlace(editor.state.doc, awaited)
      if (place) await bringFiles(editor, files, { at: place.to, awaitedName: awaited })
    },
    [editor]
  )
  const openMenuAt = useCallback<OpenMenuAt>((anchor, event) => void blockMenu.open({ anchor, ...(event ? { event, reason: 'trigger-press' } : {}) }), [blockMenu])
  useEffect(() => {
    latest.current = {
      t,
      writing,
      onLeaveTop,
      titleRest,
      starter,
      openDocument,
      upload,
      openBlockMenu: () => {
        const run = editor && selectedRun(editor.state)
        const block = run ? editor.view.nodeDOM(run.from) : null
        if (block instanceof HTMLElement) openMenuAt(block)
        return block instanceof HTMLElement
      },
    }
  })

  useEffect(() => {
    if (editor && editor.isEditable !== writing.mayEdit) editor.setEditable(writing.mayEdit, false)
  }, [editor, writing.mayEdit])
  const { started } = writing
  useEffect(() => {
    if (!editor) return
    started(editor)
    onReady({ writeAtStart: (carried, caret) => writeAtStart(editor.view, carried, caret) })
  }, [editor, onReady, started])

  const create = useCallback(
    async (title: string, range: Range, as: InsertAs) => {
      if (!editor) return
      editor.chain().focus().deleteRange(range).run()
      const place = holdPlace(editor, editor.state.selection.from)
      try {
        const made = await pageClient.create({ ...shelfOfPage(page), title, folderId: page.folderId, parentId: page.id })
        if (!editor.isDestroyed) putMadePage(editor, place.now(), { href: hrefOfDocument(page, made.id), label: made.title }, as)
        notifyDocumentsChanged()
      } catch {
        toast.error(t('createFailed'))
      } finally {
        place.letGo()
      }
    },
    [editor, page, t]
  )
  const subpagePlace = useRef<HeldPlace | null>(null)
  const putSubpage = ({ id, title }: PageView): void => {
    const place = subpagePlace.current
    if (editor && !editor.isDestroyed && place) putMadePage(editor, place.now(), { href: hrefOfDocument(page, id), label: title }, 'card')
  }
  const { create: createSubpage } = useNewPage({
    shelf: shelfOfPage(page),
    folderId: page.folderId,
    parentId: page.id,
    onCreated: (made) => {
      putSubpage(made)
      openDocument(hrefOfDocument(page, made.id))
    },
    onKept: putSubpage,
  })

  const host = useMemo(
    (): BlockHost => ({
      projectId: page.projectId,
      template: (id) => t(`templates.${id}`),
      blocksFrom: (markdown) => pageContent(readPageSource(markdown)).content ?? [],
      addSubpage: (range) => {
        if (!editor || subpagePlace.current) return
        editor.commands.deleteRange(range)
        const place = holdPlace(editor, editor.state.selection.from)
        subpagePlace.current = place
        editor.view.dom.blur()
        void createSubpage().finally(() => {
          place.letGo()
          subpagePlace.current = null
        })
      },
      pickImage: (range) => {
        editor?.chain().focus().deleteRange(range).setTextSelection(range.from).run()
        pictures.current?.click()
      },
      drawSketch: (range) => {
        if (!editor) return
        editor.commands.deleteRange(range)
        const { at } = placeAtCaret(editor.state)
        openSketch(editor, { from: at, to: at })
      },
      pickFromList: (range, as) => {
        editor?.chain().focus().deleteRange(range).run()
        setInsertAs(as)
        queueMicrotask(() => void caretMenu.open({ trigger: '@' }))
      },
      cite: (range) => {
        editor?.commands.deleteRange(range)
        setIsCiting(true)
      },
    }),
    [caretMenu, createSubpage, editor, page.projectId, t]
  )

  if (!editor) return <div className="min-h-[40svh]" aria-busy="true" />
  return (
    <BlockSurface editor={editor} isMenuOpen={isMenuOpen} onMenu={openMenuAt}>
      <CitedPassage editor={editor} cited={cited} />
      <BringFilesContext.Provider value={bringAwaited}>
        <PageCitations editor={editor} page={writing.view} isAdding={isCiting} onAdded={() => setIsCiting(false)}>
          <EditorContent editor={editor} />
        </PageCitations>
      </BringFilesContext.Provider>
      <PageSketch editor={editor} upload={upload} />
      {marks && <PageThreads editor={editor} marks={marks} linkBase={markLinkBase} />}
      {!marks?.review.draft && <SelectionToolbar editor={editor} page={writing.view} onMark={marks?.mark ?? null} onAsk={onAsk} />}
      <LinkBar editor={editor} page={writing.view} isWriting={writing.mayEdit} openDocument={openDocument} />
      {writing.mayEdit && (
        <>
          <PageStarters editor={editor} projectId={page.projectId} />
          <TableSurface editor={editor} />
          <TableControls editor={editor} />
          <PhoneBar editor={editor} isMenuOpen={isMenuOpen} onMenu={openMenuAt} />
          <BlockActions editor={editor} menu={blockMenu} onOpenChange={setIsMenuOpen} />
          <CaretMenu
            editor={editor}
            controller={caretMenu}
            host={host}
            page={writing.view}
            insertAs={insertAs}
            onCreate={(title, range, as) => void create(title, range, as)}
            onClosed={() => setInsertAs('link')}
          />
          <input
            ref={pictures}
            type="file"
            accept={PICTURES}
            multiple
            hidden
            data-testid="page-picture-input"
            onChange={(event) => {
              void bringFiles(editor, Array.from(event.target.files ?? []), placeAtCaret(editor.state))
              event.target.value = ''
            }}
          />
        </>
      )}
    </BlockSurface>
  )
}
