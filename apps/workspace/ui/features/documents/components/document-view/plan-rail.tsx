'use client'

import type { JSX } from 'react'
import { cn } from '@/lib/utils'
import { AnnotateHelp } from '../review/annotate-help'
import { MeasureHelp } from '../review/measure/measure-help'
import { ArmedStatus, HintChip } from './plan-hint'
import { PlanTools } from './plan-tools'
import type { DocumentViewState } from './use-document-view-state'

/** The plan's tools at the right edge of the stage, centred over what the sheets below leave open, with the hint that follows the cursor. */
export function PlanRail({ state, footPx }: { state: DocumentViewState; footPx: number }): JSX.Element {
  const { fileView, layout, review, viewPage } = state
  const touch = layout.device !== 'pointer'
  return (
    <>
      <div
        data-testid="plan-rail"
        className={cn(
          'pointer-events-none absolute top-0 right-5 z-10 flex items-center phone:right-[max(0.5rem,env(safe-area-inset-right))]',
          state.comparison && 'right-3 items-end pb-3',
        )}
        style={{ bottom: footPx }}
      >
        <PlanTools
          offered={state.planTools}
          view={fileView.state}
          onArm={fileView.take}
          onDraw={state.drawings.mayDraw && review.revisions.isCurrent && !state.comparison ? () => state.drawings.draw(viewPage) : undefined}
          refused={state.refusedTools}
          help={{
            measure: <MeasureHelp touch={touch} place="rail" onSheet={review.tape.unscaled(review.tape.page ?? viewPage)} />,
            point: <AnnotateHelp touch={touch} place="rail" />,
          }}
        />
      </div>
      <ArmedStatus waiting={fileView.state.wait} touch={touch} />
      {!touch && <HintChip waiting={fileView.state.wait} />}
    </>
  )
}
