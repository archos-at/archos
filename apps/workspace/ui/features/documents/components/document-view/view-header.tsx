'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowLeft, Info, Maximize2, MessageSquareText, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DOCUMENT_HEADER_ICON,
  DOCUMENT_HEADER_NAME,
  DOCUMENT_HEADER_WORD,
  DocumentHeader,
} from '@/components/ui/document-frame'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { DocumentActionsDropdown, type DocumentActionMenu } from '../document-actions'
import { ProjectClosedChip } from '@/components/projects/project-status'
import { Presence } from '../review/document-review'
import type { DocumentViewState } from './use-document-view-state'


export interface ViewHeaderProps {
  state: DocumentViewState
  placeLabel?: string
  onExpand?: () => void
  fileMenu: DocumentActionMenu
  meeting?: { status: ReactNode; people: ReactNode } | null
}

export function ViewHeader({ state, placeLabel, onExpand, fileMenu, meeting = null }: ViewHeaderProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const { actions, file, layout, onClose } = state
  const onPage = layout.placement === 'page'
  const asks = onPage && state.canAskDocument && !state.chatHosted
  return (
    <DocumentHeader testId="document-view-header">
      <div data-testid="document-view-title" className="flex min-w-20 flex-1 items-center gap-1.5 @max-sm:min-w-12">
        {onPage && placeLabel && onClose && (
          <>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('preview.view.back', { place: placeLabel })}
              data-testid="document-view-back"
              className="text-muted-foreground hover:text-foreground flex h-8 shrink-0 items-center gap-1 rounded-control text-sm pointer-coarse:h-11"
            >
              <ArrowLeft className="size-3.5" aria-hidden />
              <span className="@max-md:sr-only">{placeLabel}</span>
            </button>
            <span aria-hidden className="text-muted-foreground @max-md:hidden">
              /
            </span>
          </>
        )}
        <h2
          data-testid="document-view-name"
          className={DOCUMENT_HEADER_NAME}
          title={actions.isRenamed ? `${actions.name}\n${file.filename}` : actions.name}
        >
          {actions.name}
        </h2>
        {state.closedProjectName !== null && (
          <ProjectClosedChip projectName={state.closedProjectName} className="shrink-0" labelClassName="@max-sm:sr-only" />
        )}
      </div>
      {meeting && (
        <span data-testid="document-view-meeting-status" className="flex shrink-0 items-center gap-2">
          {meeting.status}
          {meeting.people}
        </span>
      )}
      {state.reviewEnabled && state.presenceSentence && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              role="img"
              tabIndex={0}
              aria-label={state.presenceSentence}
              data-testid="file-preview-presence"
              className="flex h-8 shrink-0 items-center rounded-full outline-none focus-visible:ring-2"
            >
              <Presence review={state.review} compact />
            </span>
          </TooltipTrigger>
          <TooltipContent>{state.presenceSentence}</TooltipContent>
        </Tooltip>
      )}
      {asks && (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={cn(DOCUMENT_HEADER_WORD, '@max-xs:hidden')}
          title={state.discussHint}
          data-testid="document-view-ask"
          data-attr="document-view-ask"
          onClick={() => state.askAbout(null)}
        >
          <MessageSquareText aria-hidden className="hidden @max-sm:block" />
          <span className="@max-sm:sr-only">{t('preview.view.ask', { productName: PRODUCT_NAME })}</span>
        </Button>
      )}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={cn(DOCUMENT_HEADER_WORD, state.detailsOpen && 'bg-accent text-foreground')}
        aria-expanded={state.detailsOpen}
        aria-controls={state.detailsOpen ? `document-details-${file.id}` : undefined}
        onClick={() => state.setDetailsOpen(!state.detailsOpen)}
        data-testid="document-view-details-toggle"
      >
        <Info aria-hidden className="hidden @max-sm:block" />
        <span className="@max-sm:sr-only">{t('preview.view.details')}</span>
      </Button>
      <DocumentActionsDropdown menu={fileMenu} scope={state.scope} surface="toolbar" />
      {!onPage && onExpand && (
        <Button
          variant="ghost"
          size="icon"
          className={DOCUMENT_HEADER_ICON}
          onClick={onExpand}
          aria-label={t('preview.view.openPage')}
          title={t('preview.view.openPage')}
          data-testid="document-view-expand"
        >
          <Maximize2 className="size-4" aria-hidden />
        </Button>
      )}
      {onClose && (
        <Button
          variant="ghost"
          size="icon"
          className={DOCUMENT_HEADER_ICON}
          onClick={onClose}
          aria-label={t('preview.closePreview')}
          data-testid="document-view-close"
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}
    </DocumentHeader>
  )
}
