'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { formatRelativeTime } from '@/lib/format'
import { fitForPageTitle } from '@/lib/pages/page-limits'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { PageSurroundingsContext, type PageSurroundings } from '../blocks/page-context'
import { usePageName } from '../hooks/use-page-name'
import { textBeforeAgent, usePageWriting } from '../hooks/use-page-writing'
import { pageJustMade, pageJustMadeOpened } from '../lib/new-page-opening'
import { PageRequestError, pageClient } from '../lib/page-client'
import { isUntitled } from '../lib/page-place'
import { PAGE_GUTTER } from '../lib/page-surface'
import type { CaretBeside } from '../lib/page-top'
import { NO_DISCUSSION, PageEditor, type PageDiscussion, type PageEditorHandle } from './page-editor'
import { AgentEditBar, HeldNotice } from './page-notices'
import { PagesBeside, PagesInside, PagesLinkingHere } from './page-neighbours'
import { PageOutline, PageSheet } from './page-sheet'
import { PageIconField } from './page-icon'
import { PageTitle, type PageTitleHandle } from './page-title'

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
  const titleHandle = useRef<PageTitleHandle>(null)
  const [titleRest] = useState(() => ({
    onReturned: (rest: string) => titleHandle.current?.takeBack(rest),
    onTakenAgain: (rest: string) => titleHandle.current?.giveAgain(rest),
  }))
  const { title, isSaved: isNamed, type: typeName, rename } = usePageName(page, () => toast.error(t('renameFailed')))
  const shownSaving = saving === 'saved' && !isNamed ? 'unsaved' : saving
  const [icon, setIcon] = useState(page.icon)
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
      icons: new Map([...view.links, ...view.linkedFrom, ...(view.parent ? [view.parent] : [])].flatMap(({ id, icon: sign }) => (sign ? [[id, sign] as const] : []))),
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

  const mark = (next: string | null): void => {
    const before = icon
    setIcon(next)
    pageClient.arrange(page.id, { icon: next }).then(notifyDocumentsChanged, () => {
      setIcon(before)
      toast.error(t('icon.failed'))
    })
  }

  const nameIfUnnamed = (proposed: string): void => {
    if (isUntitled(title) && titleField.current?.value === '') void rename(fitForPageTitle(proposed))
  }

  return (
    <PageSurroundingsContext.Provider value={surroundings}>
      <div className={cn(PAGE_GUTTER, 'text-muted-foreground mb-1 flex min-h-6 items-center justify-between gap-4 text-xs')}>
        {view.parent ? <PagesBeside page={view} parent={view.parent} openDocument={openDocument} /> : <span />}
        <span aria-live="polite" data-testid="page-saving" data-state={shownSaving} className={cn(saving === 'refused' && 'text-destructive', saving === 'offline' && 'text-warning')}>
          {mayEdit || shownSaving !== 'saved' ? t(`saving.${shownSaving}`) : t(standing === 'in_review' ? 'readOnly.review' : 'readOnly.rights')}
        </span>
      </div>
      <div className="group/head">
        <div className={PAGE_GUTTER}>
          <PageIconField icon={icon} editable={mayEdit} onChange={mark} />
        </div>
        <PageTitle field={titleField} handle={titleHandle} title={title} editable={mayEdit} autoFocus={fresh} onType={typeName} onRename={rename} onDone={intoText} />
      </div>
      {(held.length > 0 || standing === 'agent_edit') && (
        <div className={cn(PAGE_GUTTER, 'contents')}>
          <div className={cn(PAGE_GUTTER, 'mt-4 space-y-3', standing === 'agent_edit' && 'sticky top-3 z-20')}>
            {standing === 'agent_edit' && mayEdit && <AgentEditBar isWholePage={textBeforeAgent(view) === null} onDecide={decide} />}
            {held.length > 0 && <HeldNotice held={held} />}
          </div>
        </div>
      )}
      <div className="mt-4">
        <PageEditor page={page} writing={writing} discussion={asked} openDocument={openDocument} onReady={ready} onStart={nameIfUnnamed} onLeaveTop={backToTitle} titleRest={titleRest} />
      </div>
      <footer className={cn(PAGE_GUTTER, 'text-muted-foreground space-y-4 pb-10 text-xs')}>
        <PagesInside page={view} mayAdd={mayEdit} openDocument={openDocument} />
        <PagesLinkingHere pages={view.linkedFrom} openDocument={openDocument} />
        {view.editedAt && view.editedBy && <p>{t('editedBy', { name: view.editedBy, when: formatRelativeTime(view.editedAt, locale) })}</p>}
      </footer>
    </PageSurroundingsContext.Provider>
  )
}
