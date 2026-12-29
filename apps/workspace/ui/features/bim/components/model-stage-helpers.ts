

import { hasNothingToDraw, type BimViewerElement, type ViewerVisibility } from '../lib/model-index'
import { type BimModelView } from '../lib/model-link'
import type { JudgedGroup } from '../lib/judgement'

import { useModelViewport } from '../hooks/use-model-viewport'
import type { ModelViewController } from './use-model-view-controller'

/** Without a picture there is nothing to steer: the tools would lie over the words that say why. */
export const hasNoPicture = ({ source, viewport }: ModelViewController): boolean =>
  !viewport.webGpu || source.error !== null || viewport.status.phase === 'error' || hasNothingToDraw(viewport.status)

export const NO_ELEMENTS: readonly BimViewerElement[] = []

export const STAGE_HISTORY_DEPTH = 40

export interface StageStep {
  view: BimModelView | null
  visibility: ViewerVisibility | null
  /** Set where another judgement took over, so that going back brings the earlier one with its view. */
  judged?: readonly JudgedGroup[]
}

export function visibilityActions(
  viewport: ReturnType<typeof useModelViewport>,
  clearSelection: () => void,
  focusViewport: () => void,
  asOneStep: (gesture: () => void) => void
): { onHide?: () => void; onIsolate?: () => void; isolated?: boolean } {
  const elementId = viewport.selectedElementExpressId
  if (elementId === null || viewport.visibility.hidden.has(elementId)) return {}
  const isolated = viewport.visibility.isolated
  const actions = {
    isolated: isolated !== null && isolated.size === 1 && isolated.has(elementId),
    onIsolate: () => viewport.visibility.isolate([elementId]),
  }

  const expressId = viewport.selectedExpressId
  if (expressId === null) return actions
  return {
    ...actions,
    onHide: () => {
      asOneStep(() => {
        viewport.visibility.hide(expressId)
        clearSelection()
      })
      focusViewport()
    },
  }
}
