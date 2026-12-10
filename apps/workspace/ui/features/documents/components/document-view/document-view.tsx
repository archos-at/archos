'use client'

import type { JSX } from 'react'
import { useRef } from 'react'
import { documentFileUrl } from '@/lib/documents/urls'
import { SimilarPassagesDialog } from '@/features/similar-passages'
import { ReviewDoor } from './review-door'
import type { DocumentViewProps } from './document-view-props'
import { useDocumentViewState } from './use-document-view-state'
import { useViewLayout } from './use-view-layout'
import { ViewDetails } from './view-details'
import { ViewHeader } from './view-header'
import { ViewPlan } from './view-plan'
import { ViewDownloadFailure, ViewStatus } from './view-status'

export type { DocumentViewProps } from './document-view-props'

export interface DocumentViewHostProps extends DocumentViewProps {
  placeLabel?: string
}

export function DocumentView({ placeLabel, ...props }: DocumentViewHostProps): JSX.Element {
  const root = useRef<HTMLDivElement | null>(null)
  const layout = useViewLayout(root, props.placement)
  const state = useDocumentViewState(props, layout)
  return (
    <div
      ref={root}
      data-testid="document-view"
      data-placement={layout.placement}
      data-width={layout.width}
      data-device={layout.device}
      className="@container bg-card relative flex h-full min-h-0 min-w-0 flex-col"
    >
      <ViewHeader state={state} placeLabel={placeLabel} onExpand={props.onExpand} />
      <ViewStatus state={state} />
      <ViewDownloadFailure state={state} />
      <div className="flex min-h-0 flex-1">
        <ViewPlan state={state} />
        {layout.width === 'wide' && <ViewDetails state={state} detailsLead={props.detailsLead} />}
      </div>
      {layout.width === 'narrow' && <ViewDetails state={state} detailsLead={props.detailsLead} />}
      <ReviewDoor state={state} />
      <SimilarPassagesDialog
        request={state.similarAsk}
        source={{ src: documentFileUrl(state.file.id), fileName: state.actions.name, title: state.actions.name }}
        onClose={() => state.setSimilarAsk(null)}
      />
    </div>
  )
}
