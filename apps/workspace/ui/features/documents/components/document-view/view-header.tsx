'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, Info, Maximize2, MessageSquareText, X } from 'lucide-react'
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
import { isPlainClick } from '@/shared/utils/plain-click'
import { DocumentActionsDropdown, type DocumentActionMenu } from '../document-actions'
import { ProjectClosedChip } from '@/components/projects/project-status'
import { Presence } from '../review/document-review'
import type { PreviewSteps } from '../preview-steps'
import type { StepDirection } from '../../lib/step-key'
import type { CameFrom } from '../../hooks/use-page-trail'
import { hrefOnShelf } from '../../lib/copy-shelf'
import { DrawingsSwitch } from '../../plan-drawings/drawings-switch'
import { useShownTitle } from '../../pages/lib/shown-titles'
import type { DocumentViewState } from './use-document-view-state'


export interface ViewHeaderProps {
  state: DocumentViewState
  placeLabel?: string
  cameFrom?: CameFrom | null
  onExpand?: () => void
  steps?: PreviewSteps
  onStep?: (direction: StepDirection) => void
  fileMenu: DocumentActionMenu
  meeting?: { status: ReactNode; people: ReactNode } | null
}

export function ViewHeader({ state, placeLabel, cameFrom = null, onExpand, steps, onStep, fileMenu, meeting = null }: ViewHeaderProps): JSX.Element {
  const t = useTranslations(filesCopy)
  const { actions, file, layout, onClose } = state
  const name = useShownTitle(file.id) ?? actions.name
  const onPage = layout.placement === 'page'
  const parent = onPage && state.folderShelf ? (file.pageFacts?.parent ?? null) : null
  const back = cameFrom ? { place: cameFrom.title, go: cameFrom.goBack } : onPage && placeLabel && onClose ? { place: placeLabel, go: onClose } : null
  const asks = onPage && state.canAskDocument && !state.chatHosted
  return (
    <DocumentHeader testId="document-view-header">
      <div data-testid="document-view-title" className="flex min-w-20 flex-1 items-center gap-1.5 @max-sm:min-w-12">
        {back && (
          <>
            <button
              type="button"
              onClick={back.go}
              aria-label={t('preview.view.back', { place: back.place })}
              title={cameFrom ? t('preview.view.back', { place: back.place }) : undefined}
              data-testid="document-view-back"
              className="text-muted-foreground hover:text-foreground flex h-8 min-w-6 shrink-0 items-center gap-1 rounded-control text-sm @max-md:justify-center pointer-coarse:h-11 pointer-coarse:min-w-11 pointer-coarse:@max-md:-ml-2 phone:text-foreground phone:-ml-2 phone:w-11 phone:justify-center"
            >
              <ArrowLeft className="size-3.5 shrink-0 phone:size-5" aria-hidden />
              <span className="max-w-40 truncate @max-md:sr-only pointer-coarse:@max-2xl:sr-only phone:sr-only">{back.place}</span>
            </button>
            <span aria-hidden className="text-muted-foreground @max-md:hidden pointer-coarse:@max-2xl:hidden">
              /
            </span>
          </>
        )}
        {parent && parent.id !== cameFrom?.id && state.folderShelf && (
          <>
            <ParentPageLink title={parent.title} href={hrefOnShelf(state.folderShelf, parent.id)} openLinked={state.openLinked} />
            <span aria-hidden className="text-muted-foreground @max-md:hidden pointer-coarse:@max-2xl:hidden">
              /
            </span>
          </>
        )}
        <h2
          data-testid="document-view-name"
          className={DOCUMENT_HEADER_NAME}
          title={actions.isRenamed && !state.opensAsPage ? `${name}\n${file.filename}` : name}
        >
          {name}
        </h2>
        {state.closedProjectName !== null && (
          <ProjectClosedChip projectName={state.closedProjectName} className="shrink-0" labelClassName="@max-sm:sr-only" />
        )}
      </div>
      {steps && onStep && <FileSteps steps={steps} onStep={onStep} />}
      {meeting && (
        <span data-testid="document-view-meeting-status" className="flex shrink-0 items-center gap-2">
          {meeting.status}
          {meeting.people}
        </span>
      )}
      {state.discussed && state.presenceSentence && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              role="img"
              tabIndex={0}
              aria-label={state.presenceSentence}
              data-testid="file-preview-presence"
              className="flex h-8 shrink-0 items-center rounded-full focus-visible:ring-2"
            >
              <Presence review={state.discussion} compact />
            </span>
          </TooltipTrigger>
          <TooltipContent>{state.presenceSentence}</TooltipContent>
        </Tooltip>
      )}
      {state.reviewEnabled && <DrawingsSwitch documentId={file.id} drawings={state.drawings} />}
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
          <MessageSquareText aria-hidden className="hidden @max-md:block" />
          <span className="@max-md:sr-only">{t('preview.view.ask', { productName: PRODUCT_NAME })}</span>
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
        <Info aria-hidden className="hidden @max-md:block" />
        <span className="@max-md:sr-only">{t('preview.view.details')}</span>
      </Button>
      <DocumentActionsDropdown menu={fileMenu} scope={state.scope} />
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
          className={cn(DOCUMENT_HEADER_ICON, onPage && placeLabel && !cameFrom && 'phone:hidden')}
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

function ParentPageLink({ title, href, openLinked }: { title: string; href: string; openLinked: (href: string) => void }): JSX.Element {
  return (
    <a
      href={href}
      title={title}
      data-testid="document-view-parent"
      data-attr="page-path-parent"
      className="text-muted-foreground hover:text-foreground max-w-[30%] min-w-0 truncate rounded-control text-sm underline-offset-4 hover:underline @max-md:hidden pointer-coarse:@max-2xl:hidden"
      onClick={(event) => {
        if (!isPlainClick(event)) return
        event.preventDefault()
        openLinked(href)
      }}
    >
      {title}
    </a>
  )
}

function FileSteps({ steps, onStep }: { steps: PreviewSteps; onStep: (direction: StepDirection) => void }): JSX.Element | null {
  const t = useTranslations(filesCopy)
  if (!steps.previous && !steps.next) return null
  const press = (direction: StepDirection, label: string, keys: string, icon: ReactNode) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={DOCUMENT_HEADER_ICON}
      disabled={!steps[direction]}
      onClick={() => onStep(direction)}
      aria-label={label}
      aria-keyshortcuts={keys}
      title={label}
      data-step={direction}
      data-testid={`document-view-${direction}`}
      data-attr={`document-view-${direction}`}
    >
      {icon}
    </Button>
  )
  return (
    <div className="flex shrink-0 items-center @max-md:hidden pointer-coarse:@max-2xl:hidden" data-testid="document-view-steps">
      {press('previous', t('preview.previousFile'), 'ArrowLeft', <ChevronLeft className="size-4" aria-hidden />)}
      {steps.total !== null && (
        <span aria-hidden className="text-muted-foreground px-1 text-xs tabular-nums">
          {steps.position} / {steps.total}
        </span>
      )}
      {press('next', t('preview.nextFile'), 'ArrowRight', <ChevronRight className="size-4" aria-hidden />)}
    </div>
  )
}
