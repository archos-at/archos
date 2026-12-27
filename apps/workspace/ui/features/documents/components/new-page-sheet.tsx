'use client'

import { useEffect, useEffectEvent, useLayoutEffect, useRef, type JSX } from 'react'
import { useSearchParams } from 'next/navigation'
import { createPortal } from 'react-dom'
import { ArrowLeft } from 'lucide-react'
import { DOCUMENT_FRAME_ROOT, DOCUMENT_HEADER_NAME, DocumentHeader } from '@/components/ui/document-frame'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { navCopy } from '@/i18n/namespaces/nav'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { MAX_PAGE_TITLE } from '@/lib/pages/page-limits'
import { cn } from '@/lib/utils'
import { openLayer } from '@/shared/navigation/layer-steps'
import { usePageBox } from '../hooks/use-page-box'
import { leaveNewPageSheet } from '../lib/typed-ahead-saved'
import { PageSheet } from '../pages/components/page-sheet'
import { typeAhead, useNewPageOpening, type NewPageShelf } from '../pages/lib/new-page-opening'
import { PAGE_GUTTER, PAGE_TITLE } from '../pages/lib/page-surface'

const FIELD = 'block w-full resize-none bg-transparent outline-none!'

/** Stands where the new page will stand from the press that asks for it, and takes the title and the first words. */
export function NewPageSheet(): JSX.Element | null {
  const shownOn = useNewPageOpening((state) => state.shownOn)
  return shownOn === null ? null : createPortal(<Sheet shelf={shownOn} />, document.body)
}

function Sheet({ shelf }: { shelf: NewPageShelf }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const tFiles = useTranslations(filesCopy)
  const tNav = useTranslations(navCopy)
  const place = { project: tNav('sections.files'), personal: tNav('personalShelf'), office_shelf: tNav('sections.officeShelf') }[shelf]
  const box = usePageBox(!useIsMobile())
  const typed = useNewPageOpening((state) => state.typed)
  const [title = '', ...lines] = typed.split('\n')
  const text = lines.join('\n')
  const inText = lines.length > 0
  const sheet = useRef<HTMLDivElement>(null)
  const titleField = useRef<HTMLTextAreaElement>(null)
  const textField = useRef<HTMLTextAreaElement>(null)

  const pageId = useNewPageOpening((state) => state.pageId)
  const docInAddress = useSearchParams()?.get('doc') ?? null
  const standsInAddress = pageId !== null && docInAddress === pageId
  useEffect(() => {
    if (standsInAddress) return
    return openLayer(() => {
      leaveNewPageSheet()
      return true
    })
  }, [standsInAddress])

  const write = useEffectEvent((): void => (inText ? textField : titleField).current?.focus())
  useLayoutEffect(() => write(), [inText])
  useEffect(() => {
    let frame = 0
    const keepCaret = (): void => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const isTaken = useNewPageOpening.getState().shownOn === null || sheet.current?.contains(document.activeElement)
        if (!isTaken && !document.querySelector('[role="menu"]')) write()
      })
    }
    document.addEventListener('focusin', keepCaret)
    document.addEventListener('focusout', keepCaret)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('focusin', keepCaret)
      document.removeEventListener('focusout', keepCaret)
    }
  }, [])

  return (
    <div
      ref={sheet}
      role="dialog"
      aria-label={t('create')}
      data-testid="new-page-sheet"
      className="bg-card pointer-events-auto fixed inset-0 z-50"
      style={box}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.stopPropagation()
        leaveNewPageSheet()
      }}
    >
      <div className={DOCUMENT_FRAME_ROOT}>
        <DocumentHeader>
          <button
            type="button"
            onClick={leaveNewPageSheet}
            aria-label={tFiles('preview.view.back', { place })}
            data-testid="new-page-sheet-back"
            className="text-muted-foreground hover:text-foreground flex h-8 shrink-0 items-center gap-1 rounded-control text-sm pointer-coarse:h-11 phone:text-foreground phone:-ml-2 phone:w-9 phone:justify-center"
          >
            <ArrowLeft className="size-3.5 phone:size-5" aria-hidden />
            <span className="@max-md:sr-only phone:sr-only">{place}</span>
          </button>
          <span aria-hidden className="text-muted-foreground @max-md:hidden">
            /
          </span>
          <p className={DOCUMENT_HEADER_NAME} data-testid="new-page-sheet-name">
            {title.trim() || t('untitled')}
          </p>
        </DocumentHeader>
        <div className="bg-desk flex min-h-0 flex-1 justify-center overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <PageSheet>
            <div className={cn(PAGE_GUTTER, 'mb-1 min-h-6')} />
            <div className={cn(PAGE_GUTTER, 'mb-1 h-8 pointer-coarse:h-11')} />
            <div className={PAGE_GUTTER}>
              <textarea
                ref={titleField}
                rows={1}
                value={title}
                maxLength={MAX_PAGE_TITLE}
                aria-label={t('title')}
                placeholder={t('untitled')}
                className={cn(FIELD, PAGE_TITLE, 'placeholder:text-muted-foreground/60 field-sizing-content')}
                data-testid="new-page-sheet-title"
                onChange={(event) => typeAhead([event.target.value.replace(/\s*\n\s*/g, ' '), ...lines].join('\n'))}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  if (inText) textField.current?.focus()
                  else typeAhead(`${title}\n`)
                }}
              />
              <textarea
                ref={textField}
                value={text}
                aria-label={t('body')}
                placeholder={t('placeholder')}
                className={cn(FIELD, 'text-foreground text-answer placeholder:text-muted-foreground/70 mt-4 min-h-[40svh] py-1.5')}
                data-testid="new-page-sheet-text"
                onChange={(event) => typeAhead(`${title}\n${event.target.value}`)}
              />
            </div>
          </PageSheet>
        </div>
      </div>
    </div>
  )
}
