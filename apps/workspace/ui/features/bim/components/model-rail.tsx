'use client'

import type { JSX, ReactNode } from 'react'
import { ArrowDownToLine, ArrowUpToLine, MessageSquarePlus, Ruler, Scissors, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FloatingToolbar, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'

import { formatMetresIn } from '../lib/format-value'
import { measurementText } from '../lib/measure-overlay'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSlider, ViewerSurface } from './viewer'

const ARMED =
  'bg-primary text-primary-foreground hover:bg-interaction-primary-hover hover:text-primary-foreground contrast-more:text-primary-foreground'
const RAIL_TOOL = 'size-10 p-0 [&_svg]:size-5 pointer-coarse:size-11'

/** The model's tools at the right edge of the stage, square glyphs as in the file view, each named in its tooltip; what the armed one needs stands beside it. */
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
          hint={t('view.hint.measure')}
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
          hint={t('view.hint.section')}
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
          hint={t('view.hint.annotate')}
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
  hint,
  icon: Icon,
  armed,
  disabled,
  'data-attr': attr,
  'data-testid': testId,
  onClick,
  beside = null,
}: {
  label: string
  hint: string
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
      <Tooltip>
        <TooltipTrigger asChild>
          <ToolbarTextButton
            aria-label={label}
            aria-pressed={armed}
            disabled={disabled}
            className={cn('text-foreground', RAIL_TOOL, armed && ARMED)}
            data-attr={attr}
            data-testid={testId}
            onClick={onClick}
          >
            <Icon aria-hidden />
          </ToolbarTextButton>
        </TooltipTrigger>
        <TooltipContent side="left" className="max-w-56">
          <span className="block font-medium">{label}</span>
          <span className="text-background/75 block font-normal">{hint}</span>
        </TooltipContent>
      </Tooltip>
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
