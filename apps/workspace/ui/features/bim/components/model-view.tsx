'use client'

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type JSX } from 'react'
import {
  Camera,
  Eye,
  Home,
  Layers,
  Link2,
  MessageSquarePlus,
  Ruler,
  Scissors,
  TriangleAlert,
  Undo2,
  X,
  type LucideIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenuCheckboxItem, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { FloatingToolbar, TOOLBAR_WORD, ToolbarTextButton } from '@/components/ui/floating-toolbar'
import { cn } from '@/lib/utils'

import { formatMetresIn } from '../lib/format-value'
import { measurementText } from '../lib/measure-overlay'
import { humaniseIfcType } from '../lib/stage-model'
import type { BimViewerElement } from '../lib/model-index'
import type { BimModelTab } from '../lib/model-link'

import { ModelAdvancedSheet } from './model-advanced-sheet'
import { ModelInspector } from './model-inspector'
import { ModelMarksPanel } from './model-marks-panel'
import { StageCanvas } from './stage-canvas'
import { StageViewMenu } from './stage-view-menu'
import { visibilityActions } from './model-stage-helpers'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerIconButton, ViewerLegend, ViewerSlider, ViewerSurface } from './viewer'

export function elementName(element: Pick<BimViewerElement, 'name' | 'ifcType'>): string {
  return element.name?.trim() || humaniseIfcType(element.ifcType)
}

export function ModelView({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element {
  return (
    <div
      ref={model.stageRef}
      tabIndex={-1}
      data-testid="model-view"
      className="group/stage bg-desk relative size-full min-h-0 outline-none"
    >
      <ModelCanvasLayer model={model} />
      <ModelPointLayer model={model} narrow={narrow} />
      <ModelBar model={model} />
      <ModelPanels model={model} narrow={narrow} />
    </div>
  )
}

function ModelCanvasLayer({ model }: { model: ModelViewController }): JSX.Element {
  const { hoverStore, lookup, marks, measureLabels, models, model: shown, source, stageAnnouncement, viewport } = model
  const newest = viewport.measure.measurements.at(-1)
  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">
        {stageAnnouncement}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {newest ? measurementText(newest, measureLabels) : ''}
      </p>
      <StageCanvas
        isLoading={lookup.isLoading}
        error={lookup.error}
        onRetry={lookup.reload}
        hasModels={(models?.length ?? 0) > 0}
        model={shown}
        source={source}
        viewport={viewport}
        bridge={marks.bridge}
        canvasOverride={{ ...marks.canvasOverride, onHover: hoverStore.set }}
      />
    </>
  )
}

function ModelPointLayer({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element | null {
  const { hoverStore, marks, propertiesOpen, selected, stageWarning, t, toolTab, viewport } = model
  const hovered = useSyncExternalStore(hoverStore.subscribe, hoverStore.element, hoverStore.element)
  const [pillAt, setPillAt] = useState<{ x: number; y: number } | null>(null)
  const selectedId = selected?.globalId ?? null
  useEffect(() => {
    const last = hoverStore.last()
    setPillAt(selectedId && last && last.element.globalId === selectedId ? { x: last.x, y: last.y } : null)
  }, [selectedId, hoverStore])

  const resting = hovered && hovered.globalId !== selectedId && !viewport.measure.active ? hovered : null
  const tooltip = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!resting) return
    const place = (at: { x: number; y: number } | null): void => {
      if (at && tooltip.current) tooltip.current.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, 1rem)`
    }
    place(hoverStore.last())
    return hoverStore.follow(place)
  }, [resting, hoverStore])
  const offered = selected && !propertiesOpen && !marks.open && !toolTab ? selected : null
  return (
    <>
      {stageWarning && (
        <div className="absolute top-3 left-1/2 z-20 -translate-x-1/2">
          <ViewerSurface className="flex items-start gap-2 px-3 py-2 text-xs">
            <TriangleAlert className="text-warning mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            <span className="max-w-[min(28rem,calc(100cqw-5rem))]">{stageWarning.text}</span>
            {stageWarning.retry && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="-my-1 h-6 shrink-0 px-2 text-xs"
                data-attr="model-elements-retry"
                onClick={model.reloadElements}
              >
                {t('loadFailed.action')}
              </Button>
            )}
          </ViewerSurface>
        </div>
      )}
      {resting && (
        <span
          ref={tooltip}
          role="tooltip"
          data-testid="model-element-name"
          className="bg-foreground text-background pointer-events-none absolute top-0 left-0 z-20 max-w-[16rem] rounded-control px-2 py-1 text-xs whitespace-nowrap shadow-md will-change-transform"
        >
          {elementName(resting)}
          {!narrow && resting.storeyName ? ` · ${resting.storeyName}` : ''}
        </span>
      )}
      {offered && (
        <div
          role="group"
          aria-label={elementName(offered)}
          data-testid="model-element-offer"
          className={cn(
            'absolute z-30 flex max-w-[calc(100%-1.5rem)] items-stretch overflow-hidden rounded-control bg-foreground text-xs text-background shadow-md',
            pillAt ? '-translate-x-1/2 translate-y-3' : 'bottom-16 left-1/2 -translate-x-1/2'
          )}
          style={pillAt ? { left: pillAt.x, top: pillAt.y } : undefined}
        >
          <span className="min-w-0 truncate px-2.5 py-1.5 font-medium">
            {elementName(offered)}
            {!narrow && offered.storeyName ? ` · ${offered.storeyName}` : ''}
          </span>
          <PillWord label={t('view.properties')} data-attr="model-element-properties" onClick={model.openProperties} />
          {model.askAboutSelected && (
            <PillWord label={t('view.ask')} data-attr="model-element-ask" onClick={model.askAboutSelected} />
          )}
          {!narrow && marks.available && marks.review.canAnnotate && (
            <PillWord label={t('view.annotate')} data-attr="model-element-annotate" onClick={marks.startMark} />
          )}
          <button
            type="button"
            aria-label={t('stage.selection.close')}
            data-attr="model-element-close"
            className="hover:opacity-80 focus-visible:bg-background/15 border-background/25 grid place-items-center border-l px-2 outline-none"
            onClick={() => model.handleSelect(null)}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
    </>
  )
}

function PillWord({
  label,
  'data-attr': attr,
  onClick,
}: {
  label: string
  'data-attr': string
  onClick: () => void
}): JSX.Element {
  return (
    <button
      type="button"
      data-attr={attr}
      className="hover:opacity-80 focus-visible:bg-background/15 border-background/25 shrink-0 border-l px-2.5 py-1.5 outline-none pointer-coarse:min-h-11"
      onClick={onClick}
    >
      {label}
    </button>
  )
}

function BarWord({
  label,
  icon: Icon,
  pressed,
  disabled,
  'data-attr': attr,
  'data-testid': testId,
  onClick,
}: {
  label: string
  icon: LucideIcon
  pressed?: boolean
  disabled?: boolean
  'data-attr': string
  'data-testid': string
  onClick: () => void
}): JSX.Element {
  return (
    <ToolbarTextButton
      aria-pressed={pressed}
      disabled={disabled}
      className={cn('text-foreground', TOOLBAR_WORD, pressed && 'bg-accent')}
      data-attr={attr}
      data-testid={testId}
      onClick={onClick}
    >
      <Icon aria-hidden />
      {label}
    </ToolbarTextButton>
  )
}

function ModelBar({ model }: { model: ModelViewController }): JSX.Element {
  const { captureFailed, copied, copyFailed, history, locale, marks, measures, section, t, view, viewport, xrayNeedsTarget } = model
  const ready = viewport.status.phase === 'ready'
  const measuring = viewport.measure.active || viewport.measure.measurements.length > 0
  return (
    <div className="pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2">
      <ViewerLegend className="pointer-events-auto self-start" entries={model.legendEntries} />
      {measuring && (
        <ViewerSurface className="pointer-events-auto flex items-center gap-2 px-3 py-1.5" data-testid="model-measure-strip">
          {viewport.measure.active && (
            <span className="text-muted-foreground text-xs">
              {t(viewport.measure.pending ? 'viewer.measure.second' : 'viewer.measure.first')}
            </span>
          )}
          {viewport.measure.measurements.length > 0 && (
            <>
              <span className="sr-only">
                {viewport.measure.measurements.map((measurement) => measurementText(measurement, model.measureLabels)).join('; ')}
              </span>
              <span className="text-muted-foreground text-xs tabular-nums">
                {viewport.measure.measurements.length === 1
                  ? t('viewer.measure.countOne')
                  : t('viewer.measure.count', { count: viewport.measure.measurements.length })}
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
      )}
      {section && viewport.bounds && (
        <ViewerSlider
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
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs"
              aria-pressed={section.flipped}
              data-attr="model-section-flip"
              onClick={() => viewport.setSection({ ...section, flipped: !section.flipped })}
            >
              {t(section.flipped ? 'viewer.section.up' : 'viewer.section.down')}
            </Button>
          }
        />
      )}
      <div
        data-testid="model-bar"
        className="flex max-w-full flex-wrap-reverse items-center justify-center gap-2"
      >
        <FloatingToolbar
          aria-label={t('view.tools')}
          data-testid="model-tools"
          className="pointer-events-auto max-w-full flex-wrap justify-center"
        >
          {measures && (
            <BarWord
              label={t('view.measure')}
              icon={Ruler}
              pressed={viewport.measure.active}
              disabled={!ready}
              data-attr="model-measure"
              data-testid="model-tool-measure"
              onClick={model.toggleMeasure}
            />
          )}
          <BarWord
            label={t('view.section')}
            icon={Scissors}
            pressed={section !== null}
            disabled={!ready}
            data-attr="model-section"
            data-testid="model-tool-section"
            onClick={model.toggleSection}
          />
          {marks.available && marks.review.canAnnotate && (
            <BarWord
              label={t('view.annotate')}
              icon={MessageSquarePlus}
              pressed={marks.capturing || marks.draft !== null}
              disabled={!marks.canCapture}
              data-attr="model-annotate"
              data-testid="model-tool-annotate"
              onClick={marks.startMark}
            />
          )}
        </FloatingToolbar>
        <FloatingToolbar
          aria-label={t('view.place')}
          data-testid="model-place"
          className="pointer-events-auto max-w-full flex-wrap justify-center"
        >
          {history.length > 0 && (
            <ViewerIconButton label={t('stage.back')} icon={Undo2} data-attr="model-undo" onClick={model.goBack} />
          )}
          {viewport.visibility.edited && (
            <ViewerIconButton
              label={t('stage.showEverything')}
              icon={Layers}
              data-attr="model-show-everything"
              onClick={() => {
                viewport.visibility.showEverything()
                model.focusViewport()
              }}
            />
          )}
          <ViewerIconButton
            label={t('stage.home')}
            icon={Home}
            data-attr="model-fit"
            onClick={viewport.fit}
            disabled={!ready}
          />
          <StageViewMenu
            view={viewport.camera.view}
            orthographic={viewport.camera.orthographic}
            onViewChange={viewport.setView}
            onOrthographicChange={viewport.setOrthographic}
            disabled={!ready}
            extra={
              <>
                <DropdownMenuCheckboxItem
                  checked={view.xray ?? false}
                  disabled={xrayNeedsTarget}
                  onCheckedChange={(checked) => model.setView({ xray: checked === true })}
                  onSelect={(event) => event.preventDefault()}
                >
                  <Eye className="size-3.5" aria-hidden />
                  {xrayNeedsTarget ? t('viewer.xrayNeedsTarget') : t('viewer.xray')}
                </DropdownMenuCheckboxItem>
                <DropdownMenuItem onSelect={viewport.capture} data-attr="model-capture">
                  <Camera className="size-3.5" aria-hidden />
                  {captureFailed ? t('viewer.capture.failed') : t('viewer.capture.action')}
                </DropdownMenuItem>
                {model.copyViewLink && (
                  <DropdownMenuItem onSelect={model.copyViewLink} data-attr="model-copy-link">
                    <Link2 className="size-3.5" aria-hidden />
                    {copyFailed ? t('link.failed') : copied ? t('link.copied') : t('link.copy')}
                  </DropdownMenuItem>
                )}
              </>
            }
          />
        </FloatingToolbar>
      </div>
    </div>
  )
}

function ModelPanels({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element | null {
  const { detail, marks, model: shown, modelId, propertiesOpen, selectedGlobalId, t, toolTab, viewport } = model
  const placement = narrow ? 'bottom' : 'side'
  const [snap, setSnap] = useState<'peek' | 'full'>('peek')
  const side = 'absolute top-3 right-3 bottom-3 z-30 flex items-start'
  const bottom = 'absolute inset-x-0 bottom-0 z-30 flex flex-col'
  if (toolTab && modelId && shown) {
    return (
      <ModelAdvancedSheet
        open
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
          model.setView({ element: globalIds[0], highlights: [{ status, globalIds }], xray: true })
        }
        onOpenModel={model.openOtherModel}
      />
    )
  }
  if (marks.open) {
    return (
      <div className={narrow ? bottom : side}>
        <ModelMarksPanel marks={marks} placement={placement} />
      </div>
    )
  }
  if (propertiesOpen && selectedGlobalId) {
    return (
      <div className={narrow ? bottom : side}>
        <ModelInspector
          element={detail.data}
          isLoading={detail.isLoading}
          error={detail.error}
          projectId={model.projectId}
          modelFilename={shown?.filename ?? null}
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
      </div>
    )
  }
  return null
}
