'use client'

import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type JSX, type KeyboardEvent } from 'react'
import {
  Camera,
  Eye,
  FileDown,
  Home,
  Layers,
  Link2,
  Search,
  TriangleAlert,
  Undo2,
  X,
} from 'lucide-react'
import { ActionMenu } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { DropdownMenuCheckboxItem, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { FloatingToolbar } from '@/components/ui/floating-toolbar'
import { OpenModelHere } from '@/features/cad'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { CadOffer } from '@/features/cad'
import { cn } from '@/lib/utils'

import { measurementText } from '../lib/measure-overlay'
import { elementName } from '../lib/model-menu'
import type { BimModelTab } from '../lib/model-link'

import { ModelAdvancedSheet } from './model-advanced-sheet'
import { ModelInspector } from './model-inspector'
import { ModelMarksPanel } from './model-marks-panel'
import { ModelStand } from './model-stand'
import { PillNote, PillShow, useMenuWithShow } from './show-in-program'
import { PillWord } from './model-pill'
import { StageCanvas } from './stage-canvas'
import { StageViewMenu } from './stage-view-menu'
import { visibilityActions } from './model-stage-helpers'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerIconButton, ViewerLegend, ViewerSurface } from './viewer'
import { ModelHintChip } from './model-hint'
import { ModelRail } from './model-rail'
import { ModelStoreys } from './model-storeys'
import { ModelSearch } from './model-search'
import { useRoomStamps } from '../hooks/use-room-stamps'
import { modeOf } from '../lib/plan-mode'
import { usePlanDownload, type PlanDownload } from '../hooks/use-plan-download'

/** `/`, or ⌘F / Ctrl+F, while the stage has the focus and nothing is being typed. */
function opensSearch(event: KeyboardEvent<HTMLElement>): boolean {
  const target = event.target as HTMLElement
  if (target.closest('input, textarea, [contenteditable="true"]')) return false
  if (event.key === '/') return !event.metaKey && !event.ctrlKey && !event.altKey
  return (event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === 'f'
}

export function ModelView({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element {
  return (
    <OpenModelHere projectId={model.projectId}>
      <ModelStage model={model} narrow={narrow} />
    </OpenModelHere>
  )
}

/** Without a picture there is nothing to steer: the tools would lie over the words that say why. */
const hasNoPicture = ({ source, viewport }: ModelViewController): boolean =>
  !viewport.webGpu || source.error !== null || viewport.status.phase === 'error'

function ModelStage({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element {
  const camera = model.viewport.camera
  const kind = camera.section?.axis ? 'section' : 'plan'
  const drawn = kind === 'plan' ? [model.storey, model.t('view.plan')] : [model.t('view.section'), model.t(`viewer.view.${camera.view}`)]
  const planTitle = [model.model?.filename?.replace(/\.(ifc|ifczip)$/i, ''), ...drawn].filter(Boolean).join(' · ')
  const noPicture = hasNoPicture(model)
  const plan = usePlanDownload(model.model?.filename ?? null, planTitle, kind)
  return (
    <div
      ref={model.stageRef}
      tabIndex={-1}
      data-testid="model-view"
      className="bg-desk relative size-full min-h-0"
      onKeyDown={(event) => {
        if (!opensSearch(event) || model.viewport.status.phase !== 'ready') return
        event.preventDefault()
        event.stopPropagation()
        model.search.show()
      }}
    >
      <ModelCanvasLayer model={model} plan={plan} />
      <ModelPointLayer model={model} narrow={narrow} />
      {!noPicture && <ModelBar model={model} plan={plan} beside={!narrow && Boolean(model.toolTab)} />}
      {!model.toolTab && <ModelModeSwitch model={model} />}
      {!narrow && !model.toolTab && !noPicture && (
        <div data-viewer-cover="left" className="pointer-events-none absolute top-14 bottom-16 left-3 z-20 flex items-center">
          <ModelStoreys
            levels={model.levels}
            storey={model.storey}
            onSelect={model.showStorey}
            label={model.t('overview.storeys')}
            allLabel={model.t('tree.allStoreys')}
            disabled={model.viewport.status.phase !== 'ready'}
            locale={model.locale}
            plan={model.mode === 'plan'}
          />
        </div>
      )}
      {!narrow && !model.toolTab && !model.marks.open && !model.propertiesOpen && (
        <CadOffer place="viewer" className="absolute right-3 bottom-3 z-20" />
      )}
      <ModelPanels model={model} narrow={narrow} />
      {model.search.open && (
        <ModelSearch
          elements={model.elementList}
          classLabel={model.className}
          labels={{
            placeholder: model.t('search.placeholder'),
            empty: model.t('search.empty'),
            isolateAll: (count) => model.t('search.isolateAll', { count }),
            more: (count) => model.t('search.more', { count }),
          }}
          onPick={model.search.pick}
          onIsolate={model.search.isolate}
          onClose={model.search.close}
        />
      )}
      <p role="status" className="sr-only" data-testid="model-tool-armed">
        {model.state.wait ? model.t(`viewer.measure.${model.state.wait}${model.touch ? 'Touch' : ''}`) : null}
      </p>
      <ModelHintChip
        stageRef={model.stageRef}
        text={!model.touch && model.state.wait ? model.t(`viewer.measure.chip.${model.state.wait}`) : null}
      />
    </div>
  )
}

function ModelModeSwitch({ model }: { model: ModelViewController }): JSX.Element {
  const { mode, t, viewport } = model
  return (
    <div className="pointer-events-none absolute top-3 left-3 z-20 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 *:pointer-events-auto">
      {!hasNoPicture(model) && (
        <ToggleGroup
          type="single"
          segmented
          aria-label={t('view.mode')}
          data-testid="model-mode"
          className="ring-border shadow-sm ring-1"
          value={model.model ? mode : ''}
          disabled={viewport.status.phase !== 'ready'}
          onValueChange={(next) => {
            if (next === 'plan' && mode !== 'plan') model.showPlan()
            if (next === 'model' && mode !== 'model') model.showModel()
          }}
        >
          <ToggleGroupItem value="plan" size="sm" className="px-3 text-xs" data-attr="model-mode-plan">
            {t('view.plan')}
          </ToggleGroupItem>
          <ToggleGroupItem value="model" size="sm" className="px-3 text-xs" data-attr="model-mode-model">
            {t('view.model')}
          </ToggleGroupItem>
        </ToggleGroup>
      )}
      <ModelStand model={model} />
    </div>
  )
}

function ModelCanvasLayer({ model, plan }: { model: ModelViewController; plan: PlanDownload }): JSX.Element {
  const { hoverStore, lookup, marks, measureLabels, models, model: shown, source, stageAnnouncement, viewport } = model
  const newest = viewport.measure.measurements.at(-1)
  const withShow = useMenuWithShow()
  const rooms = useRoomStamps(model.modelId, model.mode === 'plan')
  return (
    <>
      <p className="sr-only" role="status" aria-live="polite">
        {stageAnnouncement}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {newest ? measurementText(newest, measureLabels) : ''}
      </p>
      <ActionMenu mode="context" entries={withShow(model.menuEntries, model.menuTarget?.element ?? null)} onOpenChange={model.onMenuOpenChange} keepHost asChild>
        <div
          className="size-full"
          onContextMenu={(event) => {
            if (!(event.target instanceof HTMLCanvasElement)) event.preventDefault()
          }}
        >
          <StageCanvas
            isLoading={lookup.isLoading}
            error={lookup.error}
            onRetry={lookup.reload}
            onSeeElements={() => model.openTool('structure')}
            hasModels={(models?.length ?? 0) > 0}
            model={shown}
            source={source}
            viewport={viewport}
            bridge={model.check.bridge}
            isVeiled={model.isAwaitingPlan}
            canvasOverride={{ ...marks.canvasOverride, glides: model.toolTab === 'compliance', onHover: hoverStore.set, onContextTarget: model.setMenuTarget, levels: model.levels, rooms, planExport: plan.planExport }}
          />
        </div>
      </ActionMenu>
    </>
  )
}

function ModelPointLayer({ model, narrow }: { model: ModelViewController; narrow: boolean }): JSX.Element | null {
  const { hoverStore, marks, propertiesOpen, selected, stageWarning, t, toolTab, viewport } = model
  const hovered = useSyncExternalStore(hoverStore.subscribe, hoverStore.element, hoverStore.element)
  const selectedId = selected?.globalId ?? null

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
  const picks = viewport.picks.ids
  const picked = useMemo(
    () => (picks.size > 1 ? model.elementList.filter(({ expressId }) => picks.has(expressId)).map(({ globalId }) => globalId) : []),
    [picks, model.elementList]
  )
  const offered = selected && picks.size === 0 && !propertiesOpen && !marks.open && !toolTab ? selected : null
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
      {picks.size > 1 && !marks.open && !toolTab && (
        <div
          role="group"
          aria-label={t('stage.picks.count', { count: picks.size })}
          data-testid="model-picks"
          className="absolute bottom-16 left-1/2 z-30 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-stretch overflow-hidden rounded-control bg-foreground text-xs text-background shadow-md"
        >
          <span className="min-w-0 truncate px-2.5 py-1.5 font-medium">{narrow ? picks.size : t('stage.picks.count', { count: picks.size })}</span>
          <PillWord
            label={t('stage.selection.isolate')}
            data-attr="model-picks-isolate"
            onClick={() => {
              model.asOneStep(() => {
                viewport.visibility.isolate([...picks])
                model.handleSelect(null)
              })
              viewport.fit()
            }}
          />
          <PillWord
            label={t('stage.selection.hide')}
            data-attr="model-picks-hide"
            onClick={() =>
              model.asOneStep(() => {
                viewport.visibility.hideAll(picks)
                model.handleSelect(null)
              })
            }
          />
          <PillShow globalIds={picked} />
          <button
            type="button"
            aria-label={t('stage.picks.clear')}
            data-attr="model-picks-clear"
            className="hover:opacity-80 focus-visible:bg-background/15 border-background/25 grid place-items-center border-l px-2"
            onClick={() => model.handleSelect(null)}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
      {(offered || (picked.length > 0 && !marks.open && !toolTab)) && <PillNote globalIds={offered ? [offered.globalId] : picked} />}
      {offered && (
        <div
          role="group"
          aria-label={elementName(offered)}
          data-testid="model-element-offer"
          className="absolute bottom-16 left-1/2 z-30 flex w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 items-stretch overflow-hidden rounded-control bg-foreground text-xs text-background shadow-md"
        >
          <span className="min-w-0 truncate px-2.5 py-1.5 font-medium">
            {elementName(offered)}
            {!narrow && offered.storeyName ? ` · ${offered.storeyName}` : ''}
          </span>
          <PillWord label={t('view.properties')} data-attr="model-element-properties" onClick={model.openProperties} />
          {model.askAboutSelected && (
            <PillWord label={t('view.ask')} data-attr="model-element-ask" onClick={model.askAboutSelected} />
          )}
          <PillShow globalIds={[offered.globalId]} />
          {!narrow && marks.available && marks.review.canAnnotate && (
            <PillWord label={t('view.annotate')} data-attr="model-element-annotate" onClick={() => marks.startMark()} />
          )}
          <button
            type="button"
            aria-label={t('stage.selection.close')}
            data-attr="model-element-close"
            className="hover:opacity-80 focus-visible:bg-background/15 border-background/25 grid place-items-center border-l px-2"
            onClick={() => model.handleSelect(null)}
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}
    </>
  )
}

function ModelBar({ model, plan, beside }: { model: ModelViewController; plan: PlanDownload; beside: boolean }): JSX.Element {
  const { captureFailed, copied, copyFailed, history, t, view, viewport, xrayNeedsTarget } = model
  const ready = viewport.status.phase === 'ready'
  return (
    <div className={cn('pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-2', beside && 'right-[27.5rem]')}>
      <ViewerLegend className="pointer-events-auto self-start" entries={model.toolTab === 'compliance' ? [] : model.legendEntries} />
      <div
        data-testid="model-bar"
        className="flex max-w-full flex-wrap-reverse items-center justify-center gap-2"
      >
        {model.isolation && (
          <FloatingToolbar data-testid="model-isolation" className="pointer-events-auto pl-3">
            <span className="text-sm">{model.isolation}</span>
            <ViewerIconButton
              label={t('stage.isolatedClear')}
              icon={X}
              data-attr="model-isolation-clear"
              onClick={() => {
                viewport.visibility.clearIsolation()
                model.focusViewport()
              }}
            />
          </FloatingToolbar>
        )}
        {model.boxed && (
          <FloatingToolbar data-testid="model-box" className="pointer-events-auto pl-3">
            <span className="text-sm">{model.boxed}</span>
            <ViewerIconButton
              label={t('menu.removeBox')}
              icon={X}
              data-attr="model-box-clear"
              onClick={() => {
                viewport.visibility.clearBox()
                model.focusViewport()
              }}
            />
          </FloatingToolbar>
        )}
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
            label={t('search.open')}
            icon={Search}
            data-attr="model-search-open"
            onClick={model.search.show}
            disabled={!ready}
          />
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
                  <span className="flex flex-col">
                    {t('viewer.xray')}
                    {xrayNeedsTarget && <span className="text-muted-foreground text-xs">{t('viewer.xrayNeedsTarget')}</span>}
                  </span>
                </DropdownMenuCheckboxItem>
                <DropdownMenuItem onSelect={viewport.capture} data-attr="model-capture">
                  <Camera className="size-3.5" aria-hidden />
                  {captureFailed ? t('viewer.capture.failed') : t('viewer.capture.action')}
                </DropdownMenuItem>
                {modeOf(viewport.camera) === 'plan' && (
                  <>
                    <DropdownMenuItem onSelect={() => plan.request('pdf')} data-attr="model-plan-pdf">
                      <FileDown className="size-3.5" aria-hidden />
                      {plan.failed === 'pdf' ? t('viewer.planExport.failed') : t('viewer.planExport.pdf')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => plan.request('dxf')} data-attr="model-plan-dxf">
                      <FileDown className="size-3.5" aria-hidden />
                      {plan.failed === 'dxf' ? t('viewer.planExport.failed') : t('viewer.planExport.action')}
                    </DropdownMenuItem>
                  </>
                )}
                {viewport.camera.section?.axis && (
                  <>
                    <DropdownMenuItem onSelect={() => plan.request('pdf')} data-attr="model-section-pdf">
                      <FileDown className="size-3.5" aria-hidden />
                      {plan.failed === 'pdf' ? t('viewer.sectionExport.failed') : t('viewer.sectionExport.pdf')}
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => plan.request('dxf')} data-attr="model-section-dxf">
                      <FileDown className="size-3.5" aria-hidden />
                      {plan.failed === 'dxf' ? t('viewer.sectionExport.failed') : t('viewer.sectionExport.dxf')}
                    </DropdownMenuItem>
                  </>
                )}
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
    if (panel) return <div className={bottom}>{panel}</div>
    return (
      <div className={cn(RAIL_COLUMN, 'right-3')}>
        <ModelRail model={model} touch={model.touch} />
      </div>
    )
  }
  return (
    <div data-viewer-cover="right" className={side}>
      {panel && <div className="pointer-events-auto flex h-full items-start">{panel}</div>}
      {!noPicture && (
        <div className="flex h-full items-center pb-13">
          <ModelRail model={model} touch={model.touch} />
        </div>
      )}
    </div>
  )
}

const RAIL_COLUMN = 'pointer-events-none absolute top-3 bottom-16 z-20 flex items-center'
