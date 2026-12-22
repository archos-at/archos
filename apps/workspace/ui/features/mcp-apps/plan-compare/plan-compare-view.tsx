'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { callTool, pictureOf, tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { PageExcerpt } from '../host/page-excerpt'
import { ZoomControls } from '../host/sheet-stage'
import { WHOLE_SHEET, zoomOnto } from '../host/zoom'
import { ChangeActions } from './change-actions'
import { comparedPageOf, pairOfInput, type ComparedPage, type ComparePair } from './compare-result'
import { PlanStage, VersionNames, type CompareMode, type Sheets } from './plan-stage'
import { PLAN_COMPARE_TOOLS } from './tool-names'

const FIRST_LOOK_PIXELS = 2000
const ZOOMED_PIXELS = 4000
const SHARP_UNTIL = 1.6

async function sheetsOf(app: ViewProps['app'], pair: ComparePair, longSide: number): Promise<Sheets> {
  const read = async (id: string) => pictureOf(await callTool(app, PLAN_COMPARE_TOOLS.page, { id, page: pair.page, longSide }))
  const [older, newer] = await Promise.all([read(pair.older), read(pair.newer)])
  if (!older || !newer) throw new Error('A page came back without its picture')
  return { older, newer }
}

export function PlanCompareView({ app, input, result, hostContext }: ViewProps) {
  const first = useMemo(() => (result ? comparedPageOf(result) : null), [result])
  const pair = useMemo(() => pairOfInput(input), [input])
  if (!result) return <Waiting />
  if (!first || !pair) return <Unreadable />
  return <Comparison app={app} first={first} pair={pair} hostContext={hostContext} />
}

function Comparison({ app, first, pair, hostContext }: Pick<ViewProps, 'app' | 'hostContext'> & { first: ComparedPage; pair: ComparePair }) {
  const t = useTranslations(mcpAppsCopy)
  const [shown, setShown] = useState({ page: pair.page, compared: first })
  const [turning, setTurning] = useState(false)
  const [missing, setMissing] = useState<number | null>(null)
  const [picked, setPicked] = useState<CompareRegion | null>(null)
  const [zoom, setZoom] = useState(WHOLE_SHEET)
  const [mode, setMode] = useState<CompareMode>('swipe')
  const { compared, page } = shown
  const sheets = useSheets(app, pair, page, zoom.scale > SHARP_UNTIL)

  const pick = (region: CompareRegion | null) => {
    setPicked(region)
    setZoom(region ? zoomOnto(region) : WHOLE_SHEET)
  }

  const turnTo = async (next: number) => {
    setTurning(true)
    setMissing(null)
    try {
      const answer = comparedPageOf(await callTool(app, PLAN_COMPARE_TOOLS.compare, { params: { id: pair.newer }, body: { older: pair.older, page: next } }))
      if (!answer) throw new Error('The comparison could not be read')
      setShown({ page: next, compared: answer })
      pick(null)
      void tellAssistant(app, `The person turned the plan comparison of "${answer.newerName}" to page ${next}. Changes there: ${answer.summary.join(' ')}`)
    } catch {
      setMissing(next)
    } finally {
      setTurning(false)
    }
  }

  const fullscreen = hostContext?.displayMode === 'fullscreen'
  const mayEnlarge = hostContext?.availableDisplayModes?.includes('fullscreen') ?? false

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h1 className="text-page-title min-w-0 font-medium text-balance">{compared.changes.length === 0 ? t('planCompare.unchanged') : t('planCompare.title', { count: compared.changes.length })}</h1>
        <div className="flex items-center">
          <Button variant="ghost" size="icon" data-testid="plan-compare-previous" disabled={turning || page === 1} onClick={() => void turnTo(page - 1)} aria-label={t('planCompare.previousPage')}>
            <ChevronLeft aria-hidden />
          </Button>
          <span className="text-muted-foreground min-w-14 text-center text-xs tabular-nums" aria-live="polite">
            {turning ? t('planCompare.turning') : t('planCompare.page', { page })}
          </span>
          <Button variant="ghost" size="icon" data-testid="plan-compare-next" disabled={turning} onClick={() => void turnTo(page + 1)} aria-label={t('planCompare.nextPage')}>
            <ChevronRight aria-hidden />
          </Button>
          {mayEnlarge && (
            <Button
              variant="ghost"
              size="icon"
              data-testid="plan-compare-enlarge"
              onClick={() => void app.requestDisplayMode({ mode: fullscreen ? 'inline' : 'fullscreen' })}
              aria-label={fullscreen ? t('planCompare.smaller') : t('planCompare.larger')}
            >
              {fullscreen ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
            </Button>
          )}
        </div>
      </header>
      {missing !== null && <Notice testId="plan-compare-missing">{t('planCompare.noPage', { page: missing })}</Notice>}
      <div className={cn('grid gap-4', fullscreen && 'md:grid-cols-[minmax(0,1fr)_22rem]')}>
        {sheets.state === 'failed' ? (
          <Notice testId="plan-compare-undrawn">{t('planCompare.undrawn')}</Notice>
        ) : (
          <div className={cn('bg-desk rounded-surface flex min-w-0 flex-col gap-3 self-start p-3 transition-opacity duration-base', turning && 'opacity-60')}>
            <VersionNames compared={compared} mode={mode} />
            {sheets.sheets ? (
              <PlanStage key={page} sheets={sheets.sheets} compared={compared} mode={mode} picked={picked} zoom={zoom} onZoom={setZoom} onPick={pick} />
            ) : (
              <div aria-hidden data-testid="plan-stage-loading" className="bg-sheet rounded-control aspect-[1.414] w-full animate-skeleton-shimmer shadow-sm motion-reduce:animate-none" />
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ToggleGroup type="single" segmented value={mode} onValueChange={(value) => value && setMode(value as CompareMode)} aria-label={t('planCompare.mode')}>
                <ToggleGroupItem value="swipe">{t('planCompare.swipe')}</ToggleGroupItem>
                <ToggleGroupItem value="overlay">{t('planCompare.overlay')}</ToggleGroupItem>
              </ToggleGroup>
              <ZoomControls zoom={zoom} onZoom={setZoom} onWhole={() => pick(null)} />
            </div>
          </div>
        )}
        <Changes key={page} app={app} documentId={pair.newer} page={page} compared={compared} sheets={sheets.state === 'drawn' ? sheets.sheets : null} picked={picked} onPick={pick} />
      </div>
    </div>
  )
}

function useSheets(app: ViewProps['app'], pair: ComparePair, page: number, closer: boolean) {
  const [loaded, setLoaded] = useState<{ page: number; pixels: number; sheets: Sheets } | { page: number; failed: true } | null>(null)
  const pixels = closer ? ZOOMED_PIXELS : FIRST_LOOK_PIXELS
  const here = loaded?.page === page ? loaded : null
  const enough = here !== null && ('failed' in here || here.pixels >= pixels)
  const { newer, older } = pair
  const load = useCallback(() => sheetsOf(app, { newer, older, page }, pixels), [app, newer, older, page, pixels])
  useEffect(() => {
    if (enough) return
    let current = true
    load().then(
      (sheets) => current && setLoaded({ page, pixels, sheets }),
      () => current && setLoaded((held) => (held?.page === page ? held : { page, failed: true })),
    )
    return () => {
      current = false
    }
  }, [enough, load, page, pixels])
  if (here && 'failed' in here) return { state: 'failed' as const }
  return { state: 'drawn' as const, sheets: here ? here.sheets : null }
}

const FIRST_CHANGES = 4
const CROP_FRAME = 4 / 3

interface ChangesProps {
  app: ViewProps['app']
  documentId: string
  page: number
  compared: ComparedPage
  sheets: Sheets | null
  picked: CompareRegion | null
  onPick: (region: CompareRegion | null) => void
}

function Changes({ app, documentId, page, compared, sheets, picked, onPick }: ChangesProps) {
  const t = useTranslations(mcpAppsCopy)
  const [all, setAll] = useState(false)
  const { changes, minor, summary } = compared
  if (changes.length === 0) return <Notice testId="plan-compare-summary">{summary.join(' ')}</Notice>
  const rows = all ? changes : changes.slice(0, FIRST_CHANGES)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ol className="flex flex-col gap-1" data-testid="plan-compare-changes">
        {rows.map((change, index) => (
          <li key={index}>
            <button
              type="button"
              data-testid="plan-compare-change"
              aria-pressed={picked === change}
              onClick={() => onPick(picked === change ? null : change)}
              className={cn(
                'rounded-surface hover:bg-hover flex w-full items-center gap-4 p-2 text-left max-sm:flex-col max-sm:items-start max-sm:gap-2 transition-colors duration-quick',
                FOCUS_RING,
                picked === change && 'bg-desk',
              )}
            >
              <span className="flex shrink-0 items-center gap-1.5">
                <PageExcerpt src={sheets?.older ?? null} box={change} frame={CROP_FRAME} alignment={compared.alignment} label={t('planCompare.before')} className="w-22" />
                <ArrowRight aria-hidden className="text-muted-foreground size-3" />
                <PageExcerpt src={sheets?.newer ?? null} box={change} frame={CROP_FRAME} label={t('planCompare.after')} className="w-22" />
              </span>
              <span className="flex min-w-0 items-baseline gap-2 text-sm">
                <span className="text-muted-foreground text-xs tabular-nums">{index + 1}</span>
                <span className="text-pretty">{change.label}</span>
              </span>
            </button>
            {picked === change && <ChangeActions app={app} change={change} number={index + 1} documentId={documentId} page={page} name={compared.newerName} />}
          </li>
        ))}
      </ol>
      {rows.length < changes.length && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="plan-compare-all" onClick={() => setAll(true)}>
          {t('planCompare.all', { count: changes.length })}
        </Button>
      )}
      {minor.length > 0 && <Notice testId="plan-compare-minor">{t('planCompare.minor', { count: minor.length })}</Notice>}
    </div>
  )
}
