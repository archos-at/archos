'use client'

import type { JSX } from 'react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { ClipboardCheck, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useTranslations } from '@/i18n'
import { bimCopy } from '@/i18n/namespaces/bim'
import { cn } from '@/lib/utils'
import type { BimViewerElement } from '../lib/model-index'
import type { BimModelTab } from '../lib/model-link'
import { findRevisionSeries, groupModelRevisions } from '../lib/revisions'
import {
  useBimCompliance,
  useBimComplianceDiff,
  useBimProfileSuggestions,
  useBimRoomSchedule,
  useBimTakeoff,
  useProjectRuleFacts,
  type BimModelHeaderView,
} from '../hooks/use-bim-model'
import { useEarlierStates } from '../hooks/use-earlier-states'
import { ViewerSurface } from './viewer'
import {
  IfcElementTable,
  IfcModelHealthPanel,
  IfcModelOverview,
  IfcSpatialTree,
} from './ifc-model-explorer'
import type { CheckStage } from '../hooks/use-model-check'
import { IfcCompliancePanel } from './ifc-compliance-panel'
import { IfcComplianceDiff } from './ifc-compliance-diff'
import { IfcModelCompare } from './ifc-model-compare'
import { IfcProfileSuggestions, IfcQuantityTakeoff, IfcRoomSchedule } from './ifc-model-tables'
import { IfcRevisionTimeline } from './ifc-revision-timeline'

let compareRequests = 0
const compareToken = (): number => (compareRequests += 1)

export interface ModelAdvancedSheetProps {
  /** Kept while a note is written over it, so the check stands where it was left. */
  hidden?: boolean
  check?: CheckStage
  onAsk?: (() => void) | null
  onClose: () => void
  projectId: string | null
  model: BimModelHeaderView
  models: readonly BimModelHeaderView[]
  elements: readonly BimViewerElement[]
  elementsLoading?: boolean
  elementsError?: boolean
  onReloadElements?: () => void
  tab: BimModelTab
  onTabChange: (tab: BimModelTab) => void
  storey: string | null
  onSelectStorey: (storey: string | null) => void
  selectedGlobalId: string | null
  onSelectElement: (element: Pick<BimViewerElement, 'globalId' | 'storeyName'> | null) => void
  onShowElements: (globalIds: string[], status?: 'fail' | 'info') => void
  onOpenModel: (model: BimModelHeaderView) => void
}

export function ModelAdvancedSheet({
  hidden = false,
  check,
  onAsk = null,
  onClose,
  projectId,
  model,
  models,
  elements,
  elementsLoading = false,
  elementsError = false,
  onReloadElements,
  tab,
  onTabChange,
  storey,
  onSelectStorey,
  selectedGlobalId,
  onSelectElement,
  onShowElements,
  onOpenModel,
}: ModelAdvancedSheetProps): JSX.Element {
  const t = useTranslations(bimCopy)
  const modelId = model.status === 'ready' ? model.id : null

  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => headingRef.current?.focus(), [])

  const [takeoffQuantity, setTakeoffQuantity] = useState<string>('NetSideArea')
  const [takeoffByMaterial, setTakeoffByMaterial] = useState(false)
  const [visited, setVisited] = useState<ReadonlySet<BimModelTab>>(() => new Set())
  useEffect(() => {
    setVisited((seen) => (seen.has(tab) ? seen : new Set(seen).add(tab)))
  }, [tab])
  const opened = (candidate: BimModelTab): boolean => visited.has(candidate)

  const quantitiesOpen = opened('quantities')
  const schedule = useBimRoomSchedule(quantitiesOpen ? modelId : null)
  const takeoff = useBimTakeoff(
    quantitiesOpen ? modelId : null,
    takeoffQuantity,
    takeoffByMaterial
  )
  const profile = useBimProfileSuggestions(opened('overview') ? modelId : null)

  const ruleFacts = useProjectRuleFacts(projectId)
  const earlierStates = useEarlierStates(model, projectId, tab === 'revisions')

  const series = useMemo(
    () => findRevisionSeries(groupModelRevisions([...models]), model.id),
    [models, model.id]
  )

  const seriesModelIds = useMemo(
    () => (series ?? { revisions: [] }).revisions.map((entry) => entry.model.id),
    [series]
  )

  const compliance = useBimCompliance(
    projectId,
    projectId && opened('compliance') ? modelId : null,
    ruleFacts,
    seriesModelIds
  )

  const previousRevision = useMemo(() => {
    if (!series) return null
    const index = series.revisions.findIndex((entry) => entry.model.id === model.id)
    return index > 0 ? series.revisions[index - 1].model : null
  }, [series, model.id])
  const complianceDiff = useBimComplianceDiff(modelId, previousRevision?.id ?? null, ruleFacts)

  const [compareRequest, setCompareRequest] = useState<{
    modelId: string
    baseModelId: string
    at: number
  } | null>(null)

  const bcfHref = useMemo(() => {
    if (!modelId || !projectId) return null
    const query = new URLSearchParams({ modelId })
    if (ruleFacts.buildingClass !== null) {
      query.set('buildingClass', String(ruleFacts.buildingClass))
    }
    if (ruleFacts.mainUse !== null) query.set('mainUse', ruleFacts.mainUse)
    return `/api/projects/${projectId}/bim/checks/export?${query.toString()}`
  }, [modelId, projectId, ruleFacts.buildingClass, ruleFacts.mainUse])

  const profileQuestionHref = useMemo(() => {
    if (!projectId) return null
    const question = `Übernimm die aus dem Modell ${model.filename} ableitbaren Projektangaben in die Projektdaten.`
    return `/app/projects/${projectId}/chat?${new URLSearchParams({ ask: question }).toString()}`
  }, [model.filename, projectId])

  return (
    <ViewerSurface
      role="complementary"
      data-viewer-cover="right"
      aria-label={t('stage.advanced')}
      className={cn(
        'absolute top-3 right-3 bottom-3 z-30 flex w-[min(26.5rem,calc(100%-1.5rem))] flex-col overflow-hidden',
        'animate-in fade-in-0 slide-in-from-right-4 duration-base ease-entrance motion-reduce:animate-none',
        hidden && 'invisible z-20'
      )}
    >
      <h2 ref={headingRef} tabIndex={-1} className="sr-only">
        {t('stage.advanced')}
      </h2>
      {/* forceMount keeps what each panel holds (search, filter, comparison, scroll) while another tab is open. */}
      <Tabs
        value={tab}
        onValueChange={(next) => onTabChange(next as BimModelTab)}
        className={cn('duration-base flex min-h-0 flex-1 flex-col transition-opacity ease-out motion-reduce:transition-none', hidden && 'opacity-40')}
      >
        <div className="flex shrink-0 items-center gap-2 p-2">
        <TabsList className="min-w-0 flex-1 justify-between overflow-x-auto *:px-2 *:text-xs">
          <TabsTrigger value="overview">{t('tabs.overview')}</TabsTrigger>
          {/* Disabled rather than removed: the tab going missing in the Archiv
              would read as the Prüfbuch having been lost, and the reader would
              go looking for it. Present and explained is the honest shape. */}
          <TabsTrigger
            value="compliance"
            disabled={projectId === null}
            title={projectId === null ? t('tabs.complianceNeedsProject') : undefined}
          >
            {t('tabs.compliance')}
          </TabsTrigger>
          <TabsTrigger value="structure">{t('tabs.structure')}</TabsTrigger>
          <TabsTrigger value="quantities">{t('tabs.quantities')}</TabsTrigger>
          <TabsTrigger value="revisions">{t('tabs.revisions')}</TabsTrigger>
        </TabsList>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-7 shrink-0 rounded-control"
          onClick={onClose}
          aria-label={t('stage.selection.close')}
        >
          <X className="size-4" aria-hidden="true" />
        </Button>
        </div>

        <TabsContent
          value="overview"
          forceMount
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 data-[state=inactive]:hidden"
        >
          {model.summary && <IfcModelOverview summary={model.summary} filename={model.filename} />}
          {model.summary?.health && (
            <IfcModelHealthPanel health={model.summary.health} onShowElements={onShowElements} />
          )}
          <IfcProfileSuggestions
            onRetry={profile.reload}
            suggestions={profile.data}
            isLoading={profile.isLoading}
            error={profile.error}
            askHref={profileQuestionHref}
          />
        </TabsContent>

        <TabsContent
          value="compliance"
          forceMount
          className="flex min-h-0 flex-1 flex-col data-[state=inactive]:hidden"
        >
          {/* `forceMount` above keeps every tab mounted, so this cannot lean on
              the trigger being disabled — the panel would still run, with no
              Gebäudeklasse and no Hauptnutzung, and render as a catalogue that
              found nothing. The sentence is the honest answer instead. */}
          {projectId === null ? (
            <EmptyState
              variant="bare"
              icon={ClipboardCheck}
              title={t('tabs.complianceNeedsProject')}
              description={t('tabs.complianceNeedsProjectDescription')}
            />
          ) : (
          <IfcCompliancePanel
            shown={tab === 'compliance'}
            check={check}
            onAsk={onAsk}
            onRetry={compliance.reload}
            factsFailed={ruleFacts.failed}
            onRetryFacts={ruleFacts.reload}
            confirmationsFailed={compliance.confirmationsFailed}
            onRetryConfirmations={compliance.reloadConfirmations}
            rules={compliance.data?.rules ?? null}
            isLoading={compliance.isLoading || !ruleFacts.ready}
            error={compliance.error}
            truncated={compliance.data?.truncated ?? false}
            missingFacts={ruleFacts.missing}
            askHref={profileQuestionHref}
            onConfirm={compliance.confirm}
            onWithdraw={compliance.withdraw}
            bcfHref={bcfHref}
          />
          )}
        </TabsContent>

        <TabsContent
          value="structure"
          forceMount
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 data-[state=inactive]:hidden"
        >
          {model.summary && (
            <IfcSpatialTree
              summary={model.summary}
              selectedStorey={storey}
              onSelectStorey={onSelectStorey}
            />
          )}
          <IfcElementTable
            elements={elements}
            isLoading={elementsLoading}
            error={elementsError}
            onRetry={onReloadElements}
            truncatedAt={model.summary?.truncatedAt ?? null}
            storeyFilter={storey}
            selectedGlobalId={selectedGlobalId}
            onSelect={onSelectElement}
          />
        </TabsContent>

        <TabsContent
          value="quantities"
          forceMount
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 data-[state=inactive]:hidden"
        >
          <IfcRoomSchedule
            onRetry={schedule.reload}
            schedule={schedule.data?.schedule ?? null}
            truncated={schedule.data?.truncated ?? false}
            isLoading={schedule.isLoading}
            error={schedule.error}
            filename={model.filename}
            selectedGlobalId={selectedGlobalId}
            onSelect={(globalId) =>
              onSelectElement(elements.find((e) => e.globalId === globalId) ?? { globalId, storeyName: null })
            }
          />
          <IfcQuantityTakeoff
            units={
              schedule.data?.schedule.units ?? { area: '', volume: '', length: '' }
            }
            onRetry={takeoff.reload}
            rows={takeoff.data?.rows ?? null}
            truncated={takeoff.data?.truncated ?? false}
            isLoading={takeoff.isLoading}
            error={takeoff.error}
            quantity={takeoffQuantity}
            onQuantityChange={setTakeoffQuantity}
            byMaterial={takeoffByMaterial}
            onByMaterialChange={setTakeoffByMaterial}
            filename={model.filename}
          />
        </TabsContent>

        <TabsContent
          value="revisions"
          forceMount
          className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 data-[state=inactive]:hidden"
        >
          <IfcRevisionTimeline
            series={series}
            currentModelId={model.id}
            onOpen={(next) => {
              setCompareRequest(null)
              onOpenModel(next)
            }}
            onCompareWithPrevious={(revision, previous) => {
              onOpenModel(revision.model)
              setCompareRequest({ modelId: revision.model.id, baseModelId: previous.id, at: compareToken() })
            }}
          />
          <IfcComplianceDiff
            baseModel={previousRevision}
            changes={complianceDiff.data?.changes ?? null}
            truncated={complianceDiff.data?.truncated ?? false}
            isLoading={complianceDiff.isLoading}
            error={complianceDiff.error}
            onRun={complianceDiff.run}
          />
          <IfcModelCompare
            modelId={model.id}
            states={earlierStates}
            candidates={models.filter(
              (candidate) => candidate.id !== model.id && candidate.status === 'ready'
            )}
            requested={compareRequest?.modelId === model.id ? compareRequest : null}
          />
        </TabsContent>
      </Tabs>
    </ViewerSurface>
  )
}
