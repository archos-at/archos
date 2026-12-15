'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowDownToLine, ArrowUpToLine, MessageSquarePlus, Ruler, Scissors, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

import { formatMetresIn } from '../lib/format-value'
import { measurementText } from '../lib/measure-overlay'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSlider, ViewerSurface } from './viewer'

const ARMED =
  'bg-primary text-primary-foreground hover:bg-interaction-primary-hover hover:text-primary-foreground contrast-more:text-primary-foreground'
const RAIL_WORD = 'h-auto w-full min-w-14 flex-col gap-1 px-2 py-1.5 [&_svg]:size-4 pointer-coarse:h-auto pointer-coarse:min-h-11'

/** The model's tools at the right edge of the stage, as on a plan; what the armed tool needs stands beside its word. */
export function ModelRail({ model, touch }: { model: ModelViewController; touch: boolean }): JSX.Element {
  const { marks, measures, section, t, viewport } = model
  const ready = viewport.status.phase === 'ready'
  const measuring = viewport.measure.active
  return (
    <FloatingToolbar
      orientation="vertical"
      aria-label={t('view.tools')}
      data-testid="model-tools"
      className="pointer-events-auto gap-1 p-1"
    >
      {measures && (
        <RailWord
          label={t('view.measure')}
          icon={Ruler}
          armed={measuring}
          disabled={!ready}
          data-attr="model-measure"
          data-testid="model-tool-measure"
          onClick={model.toggleMeasure}
          beside={(touch && measuring) || viewport.measure.measurements.length > 0 ? <MeasureBeside model={model} touch={touch} /> : null}
        />
      )}
      <RailWord
        label={t('view.section')}
        icon={Scissors}
        armed={section !== null}
        disabled={!ready || model.mode === 'plan'}
        data-attr="model-section"
        data-testid="model-tool-section"
        onClick={model.toggleSection}
        beside={section && viewport.bounds ? <SectionBeside model={model} /> : null}
      />
      {marks.available && marks.review.canAnnotate && (
        <RailWord
          label={t('view.annotate')}
          icon={MessageSquarePlus}
          armed={marks.capturing || marks.draft !== null}
          disabled={!marks.canCapture}
          data-attr="model-annotate"
          data-testid="model-tool-annotate"
          onClick={marks.startMark}
        />
      )}
    </FloatingToolbar>
  )
}

function RailWord({
  label,
  icon: Icon,
  armed,
  disabled,
  'data-attr': attr,
  'data-testid': testId,
  onClick,
  beside = null,
}: {
  label: string
  icon: LucideIcon
  armed: boolean
  disabled: boolean
  'data-attr': string
  'data-testid': string
  onClick: () => void
  beside?: ReactNode
}): JSX.Element {
  return (
    <div className="relative flex w-full">
      <ToolbarTextButton
        aria-pressed={armed}
        disabled={disabled}
        className={cn('text-foreground', RAIL_WORD, armed && ARMED)}
        data-attr={attr}
        data-testid={testId}
        onClick={onClick}
      >
        <Icon aria-hidden />
        {label}
      </ToolbarTextButton>
      {beside && <div className="absolute top-1/2 right-full mr-2 -translate-y-1/2">{beside}</div>}
    </div>
  )
}

function MeasureBeside({ model, touch }: { model: ModelViewController; touch: boolean }): JSX.Element {
  const { t, viewport } = model
  const { measurements } = viewport.measure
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
  const { locale, section, t, viewport } = model
  if (!section || !viewport.bounds) return null
  return (
    <ViewerSlider
      orientation="vertical"
      className="w-max max-w-none"
      label={t('viewer.section.height')}
      min={viewport.bounds.minMetres}
      max={viewport.bounds.maxMetres}
      value={section.atMetres}
      display={t('viewer.section.metres', { value: formatMetresIn(section.atMetres, locale) })}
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
