'use client'

import { useLayoutEffect, useRef, useState, type JSX, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { asWebAnimation, motionBase, motionInstant, useMotionToken } from '@/components/motion'
import { Lingers } from '@/components/motion/lingers'
import { SidePanelPresence } from '@/components/motion/side-panel-presence'

import type { BimModelTab } from '../lib/model-link'

import { ModelAdvancedSheet } from './model-advanced-sheet'
import { ModelInspector } from './model-inspector'
import { ModelMarksPanel } from './model-marks-panel'
import { ModelRail } from './model-rail'
import { hasNoPicture, visibilityActions } from './model-stage-helpers'
import type { ModelViewController } from './use-model-view-controller'

/** The panel or sheet over the stage and the tool rail that stands beside it. */
export function ModelPanels({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element | null {
  const { detail, marks, model: shown, modelId, propertiesOpen, selectedGlobalId, t, toolTab, viewport } = model
  const placement = narrow ? 'bottom' : 'side'
  const railRef = useRef<HTMLDivElement>(null)
  const [snap, setSnap] = useState<'peek' | 'full'>('peek')
  useRailTravel(railRef, marks.open || Boolean(propertiesOpen && selectedGlobalId))
  const side = 'pointer-events-none absolute top-3 right-3 bottom-3 z-30 flex flex-row-reverse items-start gap-2'
  const bottom = 'absolute inset-x-0 bottom-0 z-30 flex flex-col'
  if (toolTab && modelId && shown) {
    const noting = model.check.noting
    return (
      <>
      {noting && (
        <div data-viewer-cover="right" className={narrow ? bottom : side}>
          <div className={cn('pointer-events-auto flex max-h-full items-start', !narrow && 'h-full')}>
            <ModelMarksPanel marks={marks} placement={placement} swapped={!narrow} />
          </div>
        </div>
      )}
      <ModelAdvancedSheet
        hidden={noting}
        check={model.check.stage}
        judged={model.judged}
        onAsk={model.askAboutSelected}
        onClose={model.closeTool}
        projectId={model.projectId}
        model={shown}
        models={model.models ?? []}
        elements={model.elementList}
        elementsLoading={model.elementsLoading}
        elementsError={model.elementsError !== null}
        onReloadElements={model.reloadElements}
        tab={toolTab}
        onTabChange={(tab: BimModelTab) => model.setView({ tab })}
        storey={model.storey}
        onSelectStorey={(next) => model.setView({ storey: next ?? undefined, element: undefined })}
        selectedGlobalId={selectedGlobalId}
        onSelectElement={model.handleSelect}
        onShowElements={(globalIds, status = 'fail') =>
          model.setView({ element: globalIds[0], storey: undefined, highlights: [{ status, globalIds }], xray: true })
        }
        onOpenModel={model.openOtherModel}
      />
      </>
    )
  }
  const panel = marks.open ? (
    <ModelMarksPanel marks={marks} placement={placement} />
  ) : propertiesOpen && selectedGlobalId ? (
        <ModelInspector
          element={detail.data}
          isLoading={detail.isLoading}
          error={detail.error}
          projectId={model.projectId}
          modelFilename={shown?.filename ?? null}
          units={shown?.summary?.units}
          sheet={{
            placement,
            collapse: {
              snap,
              onSnapChange: setSnap,
              expandLabel: t('stage.sheet.expand'),
              collapseLabel: t('stage.sheet.collapse'),
            },
          }}
          onClose={model.closeProperties}
          {...visibilityActions(viewport, () => model.setView({ element: undefined }), model.focusViewport, model.asOneStep)}
        />
  ) : null
  const noPicture = hasNoPicture(model)
  if (narrow) {
    if (noPicture && !panel) return null
    if (panel) {
      return (
        <Lingers className={bottom} leaving={{ translate: '0 1rem' }}>
          {panel}
        </Lingers>
      )
    }
    return (
      <div data-viewer-cover="right" className={cn(RAIL_COLUMN, 'right-3')}>
        <ModelRail model={model} touch={model.touch} narrow />
      </div>
    )
  }
  return (
    <div data-viewer-cover="right" className={side}>
      <SidePanelPresence open={panel !== null} side>
        <div className="pointer-events-auto relative z-10 flex h-full items-start">{panel}</div>
      </SidePanelPresence>
      {!noPicture && (
        <div ref={railRef} className="flex h-full items-center pb-13">
          <ModelRail model={model} touch={model.touch} />
        </div>
      )}
    </div>
  )
}

/** The rail stands left of the open panel, in a row anchored on the right, and travels there when a panel comes or goes. */
function useRailTravel(rail: RefObject<HTMLElement | null>, besidePanel: boolean): void {
  const transition = useMotionToken(motionBase)
  const stood = useRef<{ inset: number; besidePanel: boolean } | null>(null)
  useLayoutEffect(() => {
    const element = rail.current
    const row = element?.parentElement
    if (!element || !row) {
      stood.current = null
      return
    }
    const inset = row.offsetWidth - element.offsetLeft - element.offsetWidth
    const before = stood.current
    stood.current = { inset, besidePanel }
    if (!before || before.besidePanel === besidePanel || transition === motionInstant || !element.animate) return
    element.animate([{ transform: `translateX(${inset - before.inset}px)` }, { transform: 'none' }], asWebAnimation(transition))
  })
}

const RAIL_COLUMN = 'pointer-events-none absolute top-3 bottom-16 z-20 flex items-center'
