'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react'
import { toast } from 'sonner'
import { useHeightGlide } from '@/components/motion/height-glide'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useLocale, useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { notifyDocumentsChanged } from '@/lib/documents/document-changes'
import { PRODUCT_NAME } from '@/lib/brand'
import { formatRelativeTime } from '@/lib/format'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { PageSurroundingsContext, type PageSurroundings } from '../blocks/page-context'
import { usePageBin } from '../hooks/use-page-bin'
import { usePageName } from '../hooks/use-page-name'
import { usePageWriting } from '../hooks/use-page-writing'
import { useStarterTitle } from '../hooks/use-starter-title'
import { useTitleShown } from '../hooks/use-title-shown'
import { pageJustMade, pageJustMadeOpened } from '../lib/new-page-opening'
import { PageRequestError, pageClient } from '../lib/page-client'
import { isUntitled } from '../lib/page-place'
import { PAGE_GUTTER } from '../lib/page-surface'
import type { CaretBeside } from '../lib/page-top'
import { NO_DISCUSSION, PageEditor, type PageDiscussion, type PageEditorHandle } from './page-editor'
import { AgentEditMenu } from './agent-edit-menu'
import { BinnedNotice, HeldNotice } from './page-notices'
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
  const onShelf = usePageWriting(page)
  const inBin = usePageBin(page.id, onShelf)
  const writing = useMemo(() => (inBin ? { ...onShelf, mayEdit: false } : onShelf), [inBin, onShelf])
  const { view, standing, held, saving, mayEdit } = writing
  const [opened] = useState(() => ({ ...page, markdown: writing.opening }))
  const editor = useRef<PageEditorHandle | null>(null)
  const titleField = useRef<HTMLTextAreaElement>(null)
  const titleHandle = useRef<PageTitleHandle>(null)
  const [titleRest] = useState(() => ({
    onReturned: (rest: string) => titleHandle.current?.takeBack(rest),
    onTakenAgain: (rest: string) => titleHandle.current?.giveAgain(rest),
  }))
  const name = usePageName(page, () => toast.error(t('renameFailed')))
  const { title, rename } = name
  const typeName = useTitleShown(page.id, name)
  const starter = useStarterTitle(page.id, rename)
  const isInReview = standing === 'in_review'
  const shownSaving = saving === 'saved' ? name.saving : saving
  const isLost = saving === 'refused' && !isInReview
  const showsAgentEdit = saving === 'saved' && !!view.agentEdit?.beforeVersionId
  const savingWords = (): string | null => {
    if (inBin) return null
    if (!mayEdit && shownSaving === 'saved') return t(isInReview ? 'readOnly.review' : 'readOnly.rights')
    if (saving === 'refused' && isInReview) return t('readOnly.reviewUnsaved')
    return showsAgentEdit ? null : t(`saving.${shownSaving}`)
  }
  const said = savingWords()
  const lastEditor = view.agentEdit ? PRODUCT_NAME : view.editedBy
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
      known: saving === 'saved' && view.contentHash === page.contentHash && !view.linksCut,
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

  const iconRoom = useRef<HTMLDivElement>(null)
  useHeightGlide(iconRoom, icon === null)

  const mark = (next: string | null): void => {
    const before = icon
    setIcon(next)
    pageClient.arrange(page.id, { icon: next }).then(notifyDocumentsChanged, () => {
      setIcon(before)
      toast.error(t('icon.failed'))
    })
  }

  return (
    <PageSurroundingsContext.Provider value={surroundings}>
      <div className={cn(PAGE_GUTTER, 'text-muted-foreground mb-1 flex min-h-6 items-center justify-between gap-4 text-xs')}>
        {view.parent ? <PagesBeside page={view} parent={view.parent} openDocument={openDocument} /> : <span />}
        <div className="flex flex-wrap items-center justify-end gap-x-2 text-right">
          {showsAgentEdit && <AgentEditMenu writing={writing} />}
          <span aria-live="polite" data-testid="page-saving" data-state={shownSaving} className={cn('empty:hidden', isLost && 'text-destructive', (shownSaving === 'offline' || (saving === 'refused' && isInReview)) && 'text-warning')}>
            {said !== null && said}
          </span>
        </div>
      </div>
      <div className="group/head">
        <div ref={iconRoom} className={PAGE_GUTTER}>
          <PageIconField icon={icon} editable={mayEdit} onChange={mark} />
        </div>
        <PageTitle field={titleField} handle={titleHandle} title={title} editable={mayEdit} autoFocus={fresh} onType={typeName} onRename={rename} onDone={intoText} />
      </div>
      <Arrival>
        {inBin && (
          <div className={cn(PAGE_GUTTER, 'mt-4')}>
            <BinnedNotice inBin={inBin} mayRestore={view.mayEdit} />
          </div>
        )}
      </Arrival>
      <Arrival>
        {held.length > 0 && (
          <div className={cn(PAGE_GUTTER, 'mt-4')}>
            <HeldNotice held={held} />
          </div>
        )}
      </Arrival>
      <div className="mt-4">
        <PageEditor page={opened} writing={writing} discussion={asked} openDocument={openDocument} onReady={ready} onLeaveTop={backToTitle} titleRest={titleRest} starter={starter} />
      </div>
      <footer className={cn(PAGE_GUTTER, 'text-muted-foreground space-y-4 pb-10 text-xs')}>
        <PagesInside page={view} mayAdd={mayEdit} openDocument={openDocument} />
        <PagesLinkingHere pages={view.linkedFrom} openDocument={openDocument} />
        {view.editedAt && lastEditor && <p data-testid="page-edited">{t(view.agentEdit && !view.agentEdit.beforeVersionId ? 'writtenBy' : 'editedBy', { name: lastEditor, when: formatRelativeTime(view.editedAt, locale) })}</p>}
      </footer>
    </PageSurroundingsContext.Provider>
  )
}
