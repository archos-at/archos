'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { NotebookText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { formatRelativeTime } from '@/lib/format'
import type { PageRef, PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { isPlainClick } from '@/shared/utils/plain-click'
import { BLOCK_ROW } from '../blocks/block-frame'
import { PageSurroundingsContext, type PageSurroundings } from '../blocks/page-context'
import { usePageWriting } from '../hooks/use-page-writing'
import { pageJustMade, pageJustMadeOpened } from '../lib/new-page-opening'
import { PageRequestError, pageClient } from '../lib/page-client'
import { isUntitled } from '../lib/page-place'
import { PAGE_GUTTER } from '../lib/page-surface'
import type { CaretBeside } from '../lib/page-top'
import { NO_DISCUSSION, PageEditor, type PageDiscussion, type PageEditorHandle } from './page-editor'
import { AgentEditBar, HeldNotice } from './page-notices'
import { PageOutline, PageSheet } from './page-sheet'
import { PageTitle } from './page-title'

export function PageDocument({
  documentId,
  discussion = NO_DISCUSSION,
  openDocument,
  onAbsent,
}: {
  documentId: string
  discussion?: PageDiscussion
  openDocument: (href: string) => void
  onAbsent?: () => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const [page, setPage] = useState<PageView | 'failed' | null>(() => pageJustMade(documentId))
  const [attempt, setAttempt] = useState(0)
  const absent = useRef(onAbsent)
  useEffect(() => {
    absent.current = onAbsent
  })
  useEffect(() => {
    const made = pageJustMade(documentId)
    if (made) {
      setPage(made)
      return pageJustMadeOpened(documentId)
    }
    const leaving = new AbortController()
    setPage(null)
    pageClient.read(documentId, leaving.signal).then(setPage, (error: unknown) => {
      if (leaving.signal.aborted) return
      if (absent.current && error instanceof PageRequestError && error.status === 404) return absent.current()
      setPage('failed')
    })
    return () => leaving.abort()
  }, [documentId, attempt])

  return (
    <PageSheet>
      {page === null ? (
        <PageOutline />
      ) : page === 'failed' ? (
        <div className={cn(PAGE_GUTTER, 'space-y-3 pb-24 text-sm')} role="alert">
          <p>{t('loadFailed')}</p>
          <Button type="button" variant="secondary" size="sm" data-attr="page-retry" onClick={() => setAttempt((count) => count + 1)}>
            {t('retry')}
          </Button>
        </div>
      ) : (
        <OpenPage key={page.id} page={page} discussion={discussion} openDocument={openDocument} />
      )}
    </PageSheet>
  )
}

function OpenPage({ page, discussion, openDocument }: { page: PageView; discussion: PageDiscussion; openDocument: (href: string) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const { locale } = useLocale()
  const writing = usePageWriting(page)
  const { view, standing, held, saving, mayEdit, decide } = writing
  const editor = useRef<PageEditorHandle | null>(null)
  const titleField = useRef<HTMLTextAreaElement>(null)
  const [title, setTitle] = useState(page.title)
  const [fresh] = useState(() => page.mayEdit && isUntitled(page.title) && page.markdown.trim() === '')
  const backToTitle = (): void => {
    const field = titleField.current
    field?.focus()
    field?.setSelectionRange(field.value.length, field.value.length)
  }
  const waiting = useRef<Parameters<PageEditorHandle['writeAtStart']> | null>(null)
  const ready = useCallback((handle: PageEditorHandle) => {
    editor.current = handle
    if (waiting.current) handle.writeAtStart(...waiting.current)
    waiting.current = null
  }, [])
  const intoText = (carried: string, caret?: CaretBeside): void => {
    if (editor.current) editor.current.writeAtStart(carried, caret)
    else waiting.current = [carried, caret]
  }

  const surroundings = useMemo(
    (): PageSurroundings => ({
      documentId: view.id,
      projectId: view.projectId,
      titles: new Map([...view.links, ...view.linkedFrom, ...(view.parent ? [view.parent] : [])].map(({ id, title: name }) => [id, name])),
      known: saving === 'saved' && view.contentHash === page.contentHash,
      openDocument,
    }),
    [openDocument, page.contentHash, saving, view]
  )

  const { onAsk } = discussion
  const { flush } = writing
  const asked = useMemo(
    (): PageDiscussion => ({
      ...discussion,
      onAsk:
        onAsk &&
        ((passage) => {
          void flush()
          onAsk(passage)
        }),
    }),
    [discussion, flush, onAsk]
  )

  const rename = (next: string): void => {
    pageClient.rename(page.id, `${next}.md`).then(
      () => {
        setTitle(next)
        notifyDocumentsChanged()
      },
      () => toast.error(t('renameFailed'))
    )
  }

  return (
    <PageSurroundingsContext.Provider value={surroundings}>
      <div className={cn(PAGE_GUTTER, 'text-muted-foreground mb-1 flex min-h-6 items-center justify-between gap-4 text-xs')}>
        {view.parent ? <ParentLink parent={view.parent} openDocument={openDocument} label={t('parent', { title: view.parent.title })} /> : <span />}
        <span aria-live="polite" data-testid="page-saving" data-state={saving} className={cn(saving === 'refused' && 'text-destructive', saving === 'offline' && 'text-warning')}>
          {mayEdit || saving !== 'saved' ? t(`saving.${saving}`) : t(standing === 'in_review' ? 'readOnly.review' : 'readOnly.rights')}
        </span>
      </div>
      <PageTitle field={titleField} title={title} editable={mayEdit} autoFocus={fresh} onRename={rename} onDone={intoText} />
      {(held.length > 0 || standing === 'agent_edit') && (
        <div className={cn(PAGE_GUTTER, 'contents')}>
          <div className={cn(PAGE_GUTTER, 'mt-4 space-y-3', standing === 'agent_edit' && 'sticky top-3 z-20')}>
            {standing === 'agent_edit' && mayEdit && <AgentEditBar onDecide={decide} />}
            {held.length > 0 && <HeldNotice held={held} />}
          </div>
        </div>
      )}
      <div className="mt-4">
        <PageEditor page={page} writing={writing} discussion={asked} openDocument={openDocument} onReady={ready} onLeaveTop={backToTitle} />
      </div>
      <footer className={cn(PAGE_GUTTER, 'text-muted-foreground space-y-4 pb-10 text-xs')}>
        {view.linkedFrom.length > 0 && <LinkedFrom pages={view.linkedFrom} openDocument={openDocument} />}
        {view.editedAt && view.editedBy && <p>{t('editedBy', { name: view.editedBy, when: formatRelativeTime(view.editedAt, locale) })}</p>}
      </footer>
    </PageSurroundingsContext.Provider>
  )
}

function ParentLink({ parent, label, openDocument }: { parent: PageRef; label: string; openDocument: (href: string) => void }): JSX.Element {
  return (
    <a
      href={parent.href}
      className="hover:text-foreground min-w-0 truncate underline-offset-4 hover:underline pointer-coarse:py-3.5"
      data-attr="page-parent-open"
      data-testid="page-parent"
      onClick={(event) => {
        if (!isPlainClick(event)) return
        event.preventDefault()
        openDocument(parent.href)
      }}
    >
      {label}
    </a>
  )
}

function LinkedFrom({ pages, openDocument }: { pages: readonly PageRef[]; openDocument: (href: string) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  return (
    <section aria-label={t('linkedFrom.title')} className="border-hairline border-t pt-4" data-testid="page-linked-from">
      <h2 className="px-2 pb-1 text-xs">{pages.length === 1 ? t('linkedFrom.one') : t('linkedFrom.other', { count: pages.length })}</h2>
      <ul className="list-none">
        {pages.map(({ id, title, href }) => (
          <li key={id}>
            <a
              href={href}
              className={cn(BLOCK_ROW, 'text-foreground')}
              data-attr="page-backlink-open"
              onClick={(event) => {
                if (!isPlainClick(event)) return
                event.preventDefault()
                openDocument(href)
              }}
            >
              <NotebookText className="text-muted-foreground size-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{title}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
