'use client'

import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import Image from 'next/image'
import { ExternalLink, MoreHorizontal, Search, X } from 'lucide-react'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DOCUMENT_DIALOG_FRAME,
  DOCUMENT_FRAME_ROOT,
  DOCUMENT_HEADER_ICON,
  DOCUMENT_HEADER_NAME,
  DocumentHeader,
  useDocumentFrameWide,
} from '@/components/ui/document-frame'
import { InsetStage } from '@/components/ui/inset-stage'
import { FittedName } from '@/components/ui/fitted-name'
import { DesktopLayoutOnly, MobileLayoutOnly } from '@/components/ui/layout-only'
import { MiddleTruncate } from '@/components/ui/middle-truncate'
import { useBackCloses } from '@/hooks/use-back-closes'
import { useIsMobile } from '@/hooks/use-is-mobile'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { knowledgeCopy } from '@/i18n/namespaces/knowledge'
import { cn } from '@/lib/utils'
import { PdfDocumentView } from './pdf-document-view'
import { RegionMarks } from './region-marks'
import { PageSheet } from './pdf-viewer-atoms'
import type { PageRegion } from '@/shared/page-region'

export interface PdfViewerDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  fileName: string
  page?: number | null
  title?: string
  src?: string
  isImage?: boolean
  picture?: boolean
  highlight?: string | null
  highlightColor?: string
  regions?: readonly PageRegion[] | null
  zoomToRegion?: boolean
  pageOverlay?: (page: number) => ReactNode
  quoteFormat?: (quote: { text: string; page: number }) => string
  onFindSimilar?: (passage: { text: string; page: number }) => void
  headerChip?: ReactNode
  headerActions?: ReactNode
  /** Entries of ⋯ above the reader's own: finding text and the browser's viewer. */
  menu?: readonly ActionMenuEntry[]
  description?: ReactNode
  /** Words on the document's own bar, below its page and zoom: what the reader steps through. */
  toolbarLead?: ReactNode
  children?: ReactNode
  aside?: ReactNode | ((frame: { wide: boolean }) => ReactNode)
  returnFocusTo?: HTMLElement | null
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
  /** A picture the browser could not load. A PDF says so itself. */
  onImageError?: () => void
}

export function PdfViewerDialog({ open, onOpenChange, fileName, page, title, src: srcOverride, isImage, picture, highlight, highlightColor, regions, zoomToRegion, pageOverlay, quoteFormat, onFindSimilar, headerChip, headerActions, menu = [], description, toolbarLead, children, aside, returnFocusTo, onKeyDown, onImageError }: PdfViewerDialogProps) {
  const t = useTranslations(knowledgeCopy)
  const tCommon = useTranslations(commonCopy)
  const root = useRef<HTMLDivElement | null>(null)
  const phone = useIsMobile()
  useBackCloses(open, () => onOpenChange(false))
  const wide = useDocumentFrameWide(root, !phone)
  const [searchRequest, setSearchRequest] = useState(0)
  const baseSrc = srcOverride ?? `/api/knowledge-base/documents/${encodeURIComponent(fileName)}`
  const src = page && !isImage ? `${baseSrc}#page=${page}` : baseSrc
  const name = title ?? fileName
  const entries: ActionMenuEntry[] = [
    ...menu,
    ...(menu.length ? [{ type: 'separator' as const }] : []),
    ...(isImage
      ? []
      : [
          {
            type: 'item' as const,
            id: 'search',
            label: t('viewer.search'),
            icon: Search,
            onSelect: () => setSearchRequest((request) => request + 1),
            movesFocus: true,
            testId: 'pdf-viewer-search',
            attr: 'pdf-viewer-search',
          },
        ]),
    { type: 'item', id: 'open-tab', label: t('viewer.openInTab'), icon: ExternalLink, href: src, testId: 'pdf-viewer-open-tab' },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        mobilePresentation="none"
        showCloseButton={false}
        data-testid="pdf-viewer-dialog"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement | null)?.focus()
        }}
        onCloseAutoFocus={(event) => {
          if (!returnFocusTo?.isConnected) return
          event.preventDefault()
          returnFocusTo.focus()
        }}
        className={DOCUMENT_DIALOG_FRAME}
        onKeyDown={onKeyDown}
      >
        <div ref={root} className={DOCUMENT_FRAME_ROOT}>
          <DocumentHeader testId="pdf-viewer-header">
            <div className="flex min-w-20 flex-1 items-center gap-1.5 @max-sm:min-w-12">
              {/* Cut in the middle, so an edition or a revision at the end of the name survives; a phone gives it two lines. */}
              <DialogTitle className={cn(DOCUMENT_HEADER_NAME, 'flex leading-normal phone:flex-1 phone:leading-[1.2]')}>
                <MobileLayoutOnly as="span">
                  <FittedName text={name} lines={2} className="w-full" />
                </MobileLayoutOnly>
                <DesktopLayoutOnly as="span">
                  <MiddleTruncate text={name} />
                </DesktopLayoutOnly>
              </DialogTitle>
              {headerChip && <span className="flex shrink-0 @max-md:hidden">{headerChip}</span>}
            </div>
            {headerActions}
            <ActionMenu
              mode="dropdown"
              entries={entries}
              align="end"
              trigger={
                <Button
                  type="button"
                  variant="secondary"
                  size="icon"
                  className={DOCUMENT_HEADER_ICON}
                  aria-label={t('viewer.actions', { name })}
                  title={t('viewer.actionsMenu')}
                  data-testid="pdf-viewer-actions"
                >
                  <MoreHorizontal className="size-4" aria-hidden />
                </Button>
              }
            />
            <DialogClose asChild>
              <Button variant="ghost" size="icon" className={DOCUMENT_HEADER_ICON} aria-label={tCommon('actions.close')} data-testid="pdf-viewer-close">
                <X className="size-4" aria-hidden />
              </Button>
            </DialogClose>
          </DocumentHeader>
          <DialogDescription className="sr-only">{description ?? t('viewer.description')}</DialogDescription>
          {children && <div className="shrink-0 px-4 pb-2.5 @max-sm:px-3">{children}</div>}
          <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
            {open &&
              (isImage ? (
                <InsetStage className="min-h-0 w-full flex-1 overflow-auto overscroll-contain p-3">
                  {/* The source streams at whatever size it happens to be, so
                      there is no intrinsic ratio to declare: 0/0 plus explicit
                      `w-auto h-auto` hands sizing back to CSS and keeps the image
                      at its natural size in the scroll frame. The `w-auto` is
                      not decoration — drop it and the browser sizes the image to
                      the width="0" attribute. `relative w-fit`: the wrapper
                      shrinks to the image, so a region's percentages are shares
                      of the IMAGE, not of the scroll frame around it. */}
                  <PageSheet className="mx-auto w-fit max-w-full">
                    <Image
                      src={src}
                      alt={name}
                      width={0}
                      height={0}
                      sizes="95vw"
                      unoptimized
                      onError={onImageError}
                      className="block h-auto w-auto max-w-full"
                    />
                    {regions?.length ? <RegionMarks regions={regions} color={highlightColor} /> : null}
                  </PageSheet>
                </InsetStage>
              ) : (
                <PdfDocumentView
                  src={baseSrc}
                  picture={picture}
                  bleed
                  title={name}
                  page={page}
                  highlight={highlight}
                  highlightColor={highlightColor}
                  regions={regions}
                  zoomToRegion={zoomToRegion}
                  pageOverlay={pageOverlay}
                  quoteFormat={quoteFormat}
                  onFindSimilar={onFindSimilar}
                  controls="plan"
                  toolbarLead={toolbarLead}
                  searchRequest={searchRequest}
                />
              ))}
            {typeof aside === 'function' ? aside({ wide }) : aside}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
