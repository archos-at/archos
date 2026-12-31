'use client'

import { useState, type JSX } from 'react'
import { ArrowDownToLine, ArrowUpToLine, Footprints, MessageSquarePlus, Ruler, Scissors } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { RailTool, ToolbarRail } from '@/components/ui/toolbar-rail'

import { formatMetresIn } from '../lib/format-value'
import { atDepth, depthOf } from '../lib/section-axis'
import { formatLevelElevation } from '../lib/stage-model'
import { measurementText } from '../lib/measure-overlay'
import { measuredTotals } from '../lib/viewer-measure'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSlider, ViewerSurface } from './viewer'

/** The model's tools in the shared rail at the right edge of the stage; what the armed one needs stands beside it. */
export function ModelRail({ model, touch, narrow = false }: { model: ModelViewController; touch: boolean; narrow?: boolean }): JSX.Element {
  const { marks, measures, section, t, viewport } = model
  const ready = viewport.status.phase === 'ready'
  const measuring = viewport.measure.active
  const measured = (touch && measuring) || viewport.measure.measurements.length > 0 ? <MeasureBeside model={model} touch={touch} /> : null
  const inPlan = model.mode === 'plan'
  const cutOnDemand = narrow && inPlan
  const [cutAsked, setCutAsked] = useState(false)
  const cutShown = !cutOnDemand || cutAsked
  const cutting = cutShown && section && viewport.bounds && viewport.cutExtent && !viewport.walk.standing ? <SectionBeside model={model} /> : null
  return (
    <ToolbarRail label={t('view.tools')} data-testid="model-tools">
      {measures && (
        <RailTool
          label={t('view.measure')}
          hint={t('view.hint.measure')}
          icon={Ruler}
          armed={measuring}
          disabled={!ready}
          data-attr="model-measure"
          data-testid="model-tool-measure"
          onClick={model.toggleMeasure}
          beside={cutting ? null : measured}
        />
      )}
      <RailTool
        label={t('view.section')}
        hint={t('view.hint.section')}
        icon={Scissors}
        armed={cutOnDemand ? cutAsked : section !== null}
        disabled={!ready || (inPlan && !narrow)}
        data-attr="model-section"
        data-testid="model-tool-section"
        onClick={cutOnDemand ? () => setCutAsked((asked) => !asked) : model.toggleSection}
        beside={
          cutting && measured ? (
            <span className="relative flex">
              <span className="absolute top-0 right-full mr-2">{measured}</span>
              {cutting}
            </span>
          ) : (
            cutting
          )
        }
      />
      <RailTool
        label={t('view.walk')}
        hint={t('view.hint.walk')}
        icon={Footprints}
        armed={viewport.walk.active}
        disabled={!ready || inPlan}
        data-attr="model-walk"
        data-testid="model-tool-walk"
        onClick={() => {
          viewport.walk.setActive(!viewport.walk.active)
          model.focusViewport()
        }}
        beside={
          viewport.walk.active ? (
            <ViewerSurface className="text-muted-foreground w-max max-w-64 px-3 py-1.5 text-xs" data-testid="model-walk-strip" role="status">
              {t(viewport.walk.standing ? 'viewer.walk.standing' : touch ? 'viewer.walk.startTouch' : 'viewer.walk.start')}
            </ViewerSurface>
          ) : null
        }
      />
      {marks.available && marks.review.canAnnotate && (
        <RailTool
          label={t('view.annotate')}
          hint={t('view.hint.annotate')}
          icon={MessageSquarePlus}
          armed={marks.capturing || marks.draft !== null}
          disabled={!marks.canCapture}
          data-attr="model-annotate"
          data-testid="model-tool-annotate"
          onClick={() => marks.startMark()}
        />
      )}
    </ToolbarRail>
  )
}

function MeasureBeside({ model, touch }: { model: ModelViewController; touch: boolean }): JSX.Element {
  const { t, viewport } = model
  const { measurements } = viewport.measure
  const totals = measuredTotals(measurements, model.measureLabels.locale)
  const wait = model.state.wait
  return (
    <ViewerSurface className="flex w-max items-center gap-2 px-3 py-1.5" data-testid="model-measure-strip">
      {touch && wait && <span className="text-muted-foreground text-xs">{t(`viewer.measure.${wait}Touch`)}</span>}
      {measurements.length > 0 && (
        <>
          <span className="sr-only">{measurements.map((measurement) => measurementText(measurement, model.measureLabels)).join('; ')}</span>
          <span className="text-muted-foreground text-xs tabular-nums">
            {measurements.length === 1 ? t('viewer.measure.countOne') : t('viewer.measure.count', { count: measurements.length })}
          </span>
          {totals.length > 0 && (
            <span className="text-xs font-medium tabular-nums" data-testid="model-measure-total">
              {t('viewer.measure.total', { value: totals.join(' · ') })}
            </span>
          )}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            aria-keyshortcuts="Backspace"
            data-attr="model-measure-take-back"
            data-testid="model-measure-take-back"
            onClick={() => {
              viewport.measure.takeBack()
              model.focusViewport()
            }}
          >
            {t('viewer.measure.takeBack')}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-7 px-2 text-xs"
            data-attr="model-measure-clear"
            onClick={() => {
              viewport.measure.clear()
              model.focusViewport()
            }}
          >
            {t('viewer.measure.clear')}
          </Button>
        </>
      )}
    </ViewerSurface>
  )
}

function SectionBeside({ model }: { model: ModelViewController }): JSX.Element | null {
  const { cutAboveFloor, cutAboveZero, locale, section, t, viewport } = model
  const extent = viewport.cutExtent
  if (!section || !viewport.bounds || !extent) return null
  if (section.axis) {
    const depth = depthOf(section, extent)
    return (
      <ViewerSlider
        orientation="vertical"
        className="w-max max-w-none"
        label={t('viewer.section.depth')}
        min={0}
        max={extent.maxMetres - extent.minMetres}
        value={depth}
        display={t('viewer.section.metres', { value: formatMetresIn(depth, locale) })}
        onChange={(next) => viewport.previewCut(atDepth(next, section, extent))}
        onCommit={(next) => viewport.setSection({ ...section, atMetres: atDepth(next, section, extent) })}
      />
    )
  }
  return (
    <ViewerSlider
      orientation="vertical"
      className="w-max max-w-none"
      label={t('viewer.section.height')}
      min={extent.minMetres}
      max={extent.maxMetres}
      value={section.atMetres}
      display={t('viewer.section.metres', {
        value: cutAboveFloor === null ? formatLevelElevation(cutAboveZero ?? section.atMetres, locale) : formatMetresIn(cutAboveFloor, locale),
      })}
      countedFrom={t(cutAboveFloor === null ? 'viewer.section.overZero' : 'viewer.section.overFloor')}
      onChange={viewport.previewCut}
      onCommit={(atMetres) => viewport.setSection({ ...section, atMetres })}
      action={
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-7 pointer-coarse:size-11"
          aria-pressed={section.flipped}
          aria-label={t(section.flipped ? 'viewer.section.up' : 'viewer.section.down')}
          title={t(section.flipped ? 'viewer.section.up' : 'viewer.section.down')}
          data-attr="model-section-flip"
          onClick={() => viewport.setSection({ ...section, flipped: !section.flipped })}
        >
          {section.flipped ? <ArrowUpToLine aria-hidden /> : <ArrowDownToLine aria-hidden />}
        </Button>
      }
    />
  )
}
