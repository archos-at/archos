'use client'

import { useImperativeHandle, useRef, type JSX, type KeyboardEvent, type Ref } from 'react'
import { DOCUMENT_FRAME_ROOT } from '@/components/ui/document-frame'
import { documentFileUrl } from '@/lib/documents/urls'
import { isPage } from '@/lib/pages/page-document'
import { SimilarPassagesDialog } from '@/features/similar-passages'
import { useShownVersion } from '../../lib/shown-version'
import { typing } from '@/components/ui/typing-target'
import type { CameFrom } from '../../hooks/use-page-trail'
import type { PreviewSteps } from '../preview-steps'
import type { StepDirection } from '../../lib/step-key'
import type { DocumentViewProps } from './document-view-props'
import { useDocumentViewState, type DocumentViewState } from './use-document-view-state'
import { useViewLayout } from './use-view-layout'
import { ViewDetails } from './view-details'
import { SidePanelPresence } from '@/components/motion/side-panel-presence'
import { ChangePanel } from './change-panel'
import { OpeningLine } from './opening-line'
import { ServerNewerLine } from './server-newer-line'
import { ViewHeader } from './view-header'
import { ViewPlan } from './view-plan'
import { useViewRound } from './view-round'
import { useFileMenu } from './use-file-menu'
import { usePrintKey } from '../../hooks/use-print-key'
import { isPrintable } from '../../lib/printable'
import { ViewDownloadFailure, ViewStatus } from './view-status'

export type { DocumentViewProps } from './document-view-props'

export interface DocumentViewHandle {
  stepBack: () => boolean
}

export interface DocumentViewHostProps extends DocumentViewProps {
  placeLabel?: string
  cameFrom?: CameFrom | null
  steps?: PreviewSteps
  onStep?: (direction: StepDirection) => void
  ref?: Ref<DocumentViewHandle>
}

export function DocumentView(props: DocumentViewHostProps): JSX.Element {
  const { file } = props
  const version = useShownVersion(isPage(file) ? { ...file, contentHash: null } : file)
  return <VersionView key={version} {...props} />
}

function VersionView({ placeLabel, cameFrom, steps, onStep, ref, ...props }: DocumentViewHostProps): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  const layout = useViewLayout(root, props.placement)
  const state = useDocumentViewState(props, layout)
  const round = useViewRound(state)
  const fileMenu = useFileMenu(state, round.menuEntries)
  const { plan, frame, stepBack } = state
  usePrintKey(root, !state.opensAsPage && isPrintable(state.file) ? () => void state.actions.print() : undefined)
  useImperativeHandle(ref, () => ({ stepBack }), [stepBack])
  return (
    <div
      ref={root}
      data-testid="document-view"
      onKeyDown={(event) =>
        planKey(
          event,
          { stepBack, measureKey: state.surface.kind === 'model' ? state.model.measureKey : plan.measureKey },
          (key) => frame.frameKey(key) || round.walkKey(key)
        )
      }
      data-placement={layout.placement}
      data-width={layout.width}
      data-device={layout.device}
      className={DOCUMENT_FRAME_ROOT}
    >
      <ViewHeader
        state={state}
        placeLabel={placeLabel}
        cameFrom={cameFrom}
        steps={steps}
        onStep={onStep}
        onExpand={props.onExpand}
        fileMenu={fileMenu}
        meeting={round.meeting.header}
      />
      <OpeningLine />
      <ViewStatus state={state} />
      <ServerNewerLine state={state} />
      <ViewDownloadFailure state={state} />
      <div className="relative flex min-h-0 flex-1">
        <ViewPlan state={state} meeting={round.meeting} fileMenu={fileMenu.entries} />
        {layout.width === 'wide' && <ViewDetails state={state} detailsLead={props.detailsLead} />}
        {layout.width === 'wide' && <ViewChanges state={state} side />}
      </div>
      {layout.width === 'narrow' && <ViewDetails state={state} detailsLead={props.detailsLead} />}
      {layout.width === 'narrow' && <ViewChanges state={state} side={false} />}
      <SimilarPassagesDialog
        request={state.similarAsk}
        source={{ src: documentFileUrl(state.file.id), fileName: state.actions.name, title: state.actions.name }}
        onClose={() => state.setSimilarAsk(null)}
      />
      {round.dialog}
    </div>
  )
}

function ViewChanges({ state, side }: { state: DocumentViewState; side: boolean }): JSX.Element | null {
  if (!state.reviewEnabled) return null
  return (
    <SidePanelPresence open={state.changes.open} side={side}>
      <ChangePanel
        changes={state.changes}
        review={state.review}
        file={state.file}
        projectId={state.scope === 'officeShelf' ? null : (state.projectId ?? null)}
        ask={{ can: state.canAsk, beside: state.chatHosted ? state.askAbout : null }}
        side={side}
        onAnnotate={state.annotateChange}
      />
    </SidePanelPresence>
  )
}

const PRESSABLE = 'button, a, [role="button"], [role="menuitem"]'

function planKey(
  event: KeyboardEvent<HTMLElement>,
  plan: { stepBack: () => boolean; measureKey: (key: string) => boolean },
  walkKey: (key: string) => boolean
): void {
  if (event.defaultPrevented) return
  if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return
  const plain = !typing(event.target) && !event.metaKey && !event.ctrlKey && !event.altKey
  const pressesItself = event.key === 'Enter' && event.target instanceof Element && event.target.closest(PRESSABLE) !== null
  const taken =
    event.key === 'Escape' ? plan.stepBack() : plain && (plan.measureKey(event.key) || (!pressesItself && walkKey(event.key)))
  if (!taken) return
  event.preventDefault()
  event.stopPropagation()
}
