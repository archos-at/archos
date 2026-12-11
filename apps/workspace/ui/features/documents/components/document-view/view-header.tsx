'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowLeft, Info, Maximize2, MessageSquareText, Search, X } from 'lucide-react'
import type { ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { DocumentActionsMenu } from '../document-actions'
import { exportMenuFor } from '../review/review-export-menu'
import { ProjectClosedChip } from '@/components/projects/project-status'
import { Presence } from '../review/document-review'
import type { DocumentViewState } from './use-document-view-state'

const HEADER_PRESS = 'h-8 shrink-0 pointer-coarse:h-11'
const HEADER_ICON = 'size-8 shrink-0 pointer-coarse:size-11'

export interface ViewHeaderProps {
  state: DocumentViewState
  placeLabel?: string
  onExpand?: () => void
  menuEntries?: readonly ActionMenuEntry[]
  meeting?: { status: ReactNode; people: ReactNode } | null
}

export function ViewHeader({ state, placeLabel, onExpand, menuEntries, meeting = null }: ViewHeaderProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const { actions, file, layout, onClose } = state
  const onPage = layout.placement === 'page'
  const asks = onPage && state.canAskDocument && !state.chatHosted
  const protocol = state.reviewEnabled
    ? exportMenuFor(state.review.annotations, file.id, state.protocolFiling, { inMenu: true })
    : null
  const extraEntries: readonly ActionMenuEntry[] = [
    ...(state.searchable
      ? [
          {
            type: 'item' as const,
            id: 'search',
            label: t('preview.view.search'),
            icon: Search,
            onSelect: state.askSearch,
            movesFocus: true,
            testId: 'document-view-search',
            attr: 'document-view-search',
          },
        ]
      : []),
    ...(protocol ? [{ type: 'submenu' as const, id: 'protocol', menu: protocol }] : []),
    ...(menuEntries ?? []),
  ]
  return (
    <header
      data-testid="document-view-header"
      className="flex min-h-12 shrink-0 items-center gap-1.5 pt-[max(0.625rem,env(safe-area-inset-top))] pr-3 pb-2.5 pl-4 @max-sm:gap-1 @max-sm:pr-2 @max-sm:pl-3 @max-xs:gap-0.5 @max-xs:pr-1"
    >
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
          className="text-foreground min-w-0 truncate text-sm font-medium"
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
          className={cn(HEADER_PRESS, '@max-xs:hidden @max-sm:w-8 @max-sm:px-0 pointer-coarse:@max-sm:w-11')}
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
        className={cn(HEADER_PRESS, '@max-sm:w-8 @max-sm:px-0 pointer-coarse:@max-sm:w-11', state.detailsOpen && 'bg-accent text-foreground')}
        aria-expanded={state.detailsOpen}
        aria-controls={state.detailsOpen ? `document-details-${file.id}` : undefined}
        onClick={() => state.setDetailsOpen(!state.detailsOpen)}
        data-testid="document-view-details-toggle"
      >
        <Info aria-hidden className="hidden @max-sm:block" />
        <span className="@max-sm:sr-only">{t('preview.view.details')}</span>
      </Button>
      <DocumentActionsMenu
        document={file}
        scope={state.scope}
        actions={['download', 'downloadPdf', 'openNewTab', 'copyLink', 'rename', 'delete']}
        canManage={state.canManage}
        linkable={state.pageHref !== null}
        href={state.pageHref}
        extraEntries={extraEntries}
        surface="toolbar"
        onRenamed={state.onRenamed}
        onDeleted={state.handleDeleted}
      />
      {!onPage && onExpand && (
        <Button
          variant="ghost"
          size="icon"
          className={HEADER_ICON}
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
          className={HEADER_ICON}
          onClick={onClose}
          aria-label={t('preview.closePreview')}
          data-testid="document-view-close"
        >
          <X className="size-4" aria-hidden />
        </Button>
      )}
    </header>
  )
}
