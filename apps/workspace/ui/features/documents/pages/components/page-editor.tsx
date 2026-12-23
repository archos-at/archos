'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import type { JSONContent, Range } from '@tiptap/core'
import { EditorContent, useEditor } from '@tiptap/react'
import { toast } from 'sonner'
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
import type { PageWriting } from '../hooks/use-page-writing'
import { awaitedNameAt, fillAwaited } from '../lib/awaited-file'
import { selectedRun } from '../lib/block-selection'
import { isFromOthers } from '../lib/edit-origin'
import { pageClient } from '../lib/page-client'
import { placeBlocks, type BlockHost, type InsertAs } from '../lib/page-blocks'
import { pageExtensions, type PlaceholderKind } from '../lib/page-extensions'
import { followLink } from '../lib/page-links'
import { pastedHtml, pastedText } from '../lib/page-paste'
import { hrefOfDocument, shelfOfPage } from '../lib/page-place'
import { pageContent, readPageSource } from '../lib/page-source'
import { isAtTop, writeAtStart, type CaretBeside } from '../lib/page-top'
import { focusInPlace } from '../lib/still-focus'
import type { TitleRestMoves } from '../lib/title-rest'
import { PAGE_GUTTER, PAGE_SURFACE } from '../lib/page-surface'
import { isPicture, pictureSource, uploadBesidePage } from '../lib/page-upload'
import { BlockActions } from './block-actions'
import { BlockSurface, type OpenMenuAt } from './block-surface'
import { CaretMenu } from './caret-menu'
import { PhoneBar } from './phone-bar'
import { CitedPassage } from './cited-passage'
import { PageThreads } from './page-threads'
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

interface FilePlace {
  readonly at?: number
  readonly awaited?: string | null
}

export interface PageEditorHandle {
  readonly writeAtStart: (carried: string, caret?: CaretBeside) => void
}

export function PageEditor({
  page,
  writing,
  discussion: { marks, markLinkBase, onAsk, cited },
  openDocument,
  onReady,
  onStart,
  onLeaveTop,
  titleRest,
}: {
  page: PageView
  writing: PageWriting
  discussion: PageDiscussion
  openDocument: (href: string) => void
  onReady: (handle: PageEditorHandle) => void
  onStart: (title: string) => void
  onLeaveTop: () => void
  titleRest: TitleRestMoves
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [caretMenu] = useState(createTriggerMenuController)
  const [insertAs, setInsertAs] = useState<InsertAs>('link')
  const [blockMenu] = useState<MenuController>(() => createMenuController())
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const pictures = useRef<HTMLInputElement>(null)
  const pictureRange = useRef<Range | null>(null)
  const latest = useRef({ t, writing, onLeaveTop, titleRest, openDocument, addFiles: (_files: File[], _place?: FilePlace): void => undefined, openBlockMenu: (): boolean => false })

  const [setup] = useState(() => ({
    content: pageContent(readPageSource(page.markdown)),
    extensions: pageExtensions({
      placeholder: (kind) => latest.current.t(HINTS[kind]),
      taskLabel: (text) => text.trim() || latest.current.t('blocks.taskList.name'),
      openBlockMenu: () => latest.current.openBlockMenu(),
      titleRest: {
        onReturned: (rest) => latest.current.titleRest.onReturned(rest),
        onTakenAgain: (rest) => latest.current.titleRest.onTakenAgain(rest),
      },
    }),
  }))
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editable: writing.mayEdit,
    enableContentCheck: true,
    ...setup,
    editorProps: {
      handleKeyDown: (view, event) => {
        const isLeaving = event.key === 'ArrowUp' && !(event.shiftKey || event.altKey || event.metaKey || event.ctrlKey) && isAtTop(view)
        if (isLeaving) latest.current.onLeaveTop()
        return isLeaving
      },
      handleDOMEvents: { click: (view, event) => followLink(view, event, latest.current.openDocument) },
      attributes: { class: cn(PAGE_SURFACE, PAGE_GUTTER), role: 'textbox', 'aria-multiline': 'true', 'aria-label': t('body'), 'data-testid': 'page-body' },
      transformPastedHTML: pastedHtml,
      clipboardTextParser: (text, $context, plain, view) => pastedText(text, $context, plain, view.state.schema) as never,
      handlePaste: (view, event) => takeFiles(event.clipboardData?.files, { awaited: awaitedNameAt(view.state.doc, view.state.selection.from) }),
      handleDrop: (view, event, _slice, moved) => {
        const over = view.posAtCoords({ left: event.clientX, top: event.clientY })
        return !moved && takeFiles(event.dataTransfer?.files, over ? { at: over.pos, awaited: awaitedNameAt(view.state.doc, over.inside) } : {})
      },
    },
    onCreate: ({ editor: created }) => {
      focusInPlace(created.view.dom)
      writing.started(created)
    },
    onUpdate: ({ transaction }) => {
      if (!isFromOthers(transaction)) latest.current.writing.changed()
    },
  })

  const takeFiles = (files: FileList | null | undefined, place: FilePlace): boolean => {
    const taken = Array.from(files ?? [])
    if (taken.length === 0) return false
    latest.current.addFiles(taken, place)
    return true
  }

  const addFiles = useCallback(
    async (files: File[], { at, awaited }: FilePlace = {}): Promise<void> => {
      if (!editor) return
      const uploads = files.map((file, order) => {
        const waiting = toast.loading(t('image.uploading', { name: file.name }))
        const waitsHere = order === 0 ? awaited : null
        return uploadBesidePage(page, file)
          .then(({ id, name }) => {
            toast.dismiss(waiting)
            if (editor.isDestroyed) return
            const block: JSONContent = isPicture(file)
              ? { type: 'image', attrs: { src: pictureSource(id), alt: waitsHere || null } }
              : { type: 'fileCard', attrs: { href: hrefOfDocument(page, id), label: name } }
            if (waitsHere && fillAwaited(editor, waitsHere, block)) return
            if (at !== undefined && at <= editor.state.doc.content.size) editor.chain().insertContentAt(at, block).run()
            else placeBlocks(editor, { from: editor.state.selection.to, to: editor.state.selection.to }, [block], 'after')
          })
          .catch(() => void toast.error(t('image.failed', { name: file.name }), { id: waiting }))
      })
      await Promise.all(uploads)
    },
    [editor, page, t]
  )
  const bringFiles = useCallback<BringFiles>((files, awaited) => addFiles(files, { awaited }), [addFiles])
  const openMenuAt = useCallback<OpenMenuAt>((anchor, event) => void blockMenu.open({ anchor, ...(event ? { event, reason: 'trigger-press' } : {}) }), [blockMenu])
  useEffect(() => {
    latest.current = {
      t,
      writing,
      onLeaveTop,
      titleRest,
      openDocument,
      addFiles: (files, place) => void addFiles(files, place),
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
  useEffect(() => {
    if (editor) onReady({ writeAtStart: (carried, caret) => writeAtStart(editor.view, carried, caret) })
  }, [editor, onReady])

  const create = useCallback(
    async (title: string, range: Range, as: InsertAs) => {
      if (!editor) return
      editor.chain().focus().deleteRange(range).run()
      const at = editor.state.selection.from
      try {
        const made = await pageClient.create({ ...shelfOfPage(page), title, folderId: page.folderId, parentId: page.id })
        const href = hrefOfDocument(page, made.id)
        const attrs = { href, label: made.title }
        const place = Math.min(at, editor.state.doc.content.size)
        if (as === 'card') placeBlocks(editor, { from: place, to: place }, [{ type: 'pageCard', attrs }], 'after')
        else
          editor
            .chain()
            .insertContentAt(place, [{ type: 'documentLink', attrs }, { type: 'text', text: ' ' }])
            .focus()
            .run()
        notifyDocumentsChanged()
        return href
      } catch {
        toast.error(t('createFailed'))
        return undefined
      }
    },
    [editor, page, t]
  )

  const host = useMemo(
    (): BlockHost => ({
      projectId: page.projectId,
      template: (id) => t(`templates.${id}`),
      blocksFrom: (markdown) => pageContent(readPageSource(markdown)).content ?? [],
      addSubpage: (range) => {
        void create(t('untitled'), range, 'card').then(async (href) => {
          if (href) openDocument(href)
        })
      },
      pickImage: (range) => {
        editor?.chain().focus().deleteRange(range).run()
        pictureRange.current = { from: range.from, to: range.from }
        pictures.current?.click()
      },
      pickFromList: (range, as) => {
        editor?.chain().focus().deleteRange(range).run()
        setInsertAs(as)
        queueMicrotask(() => void caretMenu.open({ trigger: '@' }))
      },
    }),
    [caretMenu, create, editor, openDocument, page.projectId, t]
  )

  if (!editor) return <div className="min-h-[40svh]" aria-busy="true" />
  return (
    <BlockSurface editor={editor} isMenuOpen={isMenuOpen} onMenu={openMenuAt}>
      <CitedPassage editor={editor} cited={cited} />
      <BringFilesContext.Provider value={bringFiles}>
        <EditorContent editor={editor} />
      </BringFilesContext.Provider>
      {marks && <PageThreads editor={editor} marks={marks} linkBase={markLinkBase} />}
      {!marks?.review.draft && <SelectionToolbar editor={editor} page={writing.view} onMark={marks?.mark ?? null} onAsk={onAsk} />}
      {writing.mayEdit && (
        <>
          <PageStarters editor={editor} projectId={page.projectId} onStart={onStart} />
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
              void addFiles(Array.from(event.target.files ?? []))
              event.target.value = ''
            }}
          />
        </>
      )}
    </BlockSurface>
  )
}
