'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Maximize2, Minimize2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { callTool, pictureOf, tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { comparedPageOf, pairOfInput, WHOLE_SHEET, zoomOnto, type ComparedPage, type ComparePair } from './compare-result'
import { PlanStage, type CompareMode } from './plan-stage'
import { PLAN_COMPARE_TOOLS } from './tool-names'

const FIRST_LOOK_PIXELS = 2000
const ZOOMED_PIXELS = 4000

interface Sheets {
  older: string
  newer: string
}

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
  const [mode, setMode] = useState<CompareMode>('swipe')
  const { compared, page } = shown
  const sheets = useSheets(app, pair, page, picked !== null)

  const turnTo = async (next: number) => {
    setTurning(true)
    setMissing(null)
    try {
      const answer = comparedPageOf(await callTool(app, PLAN_COMPARE_TOOLS.compare, { params: { id: pair.newer }, body: { older: pair.older, page: next } }))
      if (!answer) throw new Error('The comparison could not be read')
      setShown({ page: next, compared: answer })
      setPicked(null)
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
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-2">
        <ToggleGroup type="single" value={mode} onValueChange={(value) => value && setMode(value as CompareMode)} aria-label={t('planCompare.mode')}>
          <ToggleGroupItem value="swipe">{t('planCompare.swipe')}</ToggleGroupItem>
          <ToggleGroupItem value="overlay">{t('planCompare.overlay')}</ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" data-testid="plan-compare-previous" disabled={turning || page === 1} onClick={() => void turnTo(page - 1)} aria-label={t('planCompare.previousPage')}>
            <ChevronLeft aria-hidden />
          </Button>
          <span className="text-muted-foreground text-xs tabular-nums" aria-live="polite">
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
      {sheets.state === 'failed' ? (
        <Notice testId="plan-compare-undrawn">{t('planCompare.undrawn')}</Notice>
      ) : (
        <PlanStage
          key={page}
          sheets={sheets.sheets}
          compared={compared}
          mode={mode}
          picked={picked}
          zoom={picked ? zoomOnto(picked) : WHOLE_SHEET}
          onPick={setPicked}
        />
      )}
      <Changes compared={compared} picked={picked} onPick={setPicked} />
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

function Changes({ compared, picked, onPick }: { compared: ComparedPage; picked: CompareRegion | null; onPick: (region: CompareRegion | null) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { changes, minor, summary } = compared
  if (changes.length === 0) return <Notice testId="plan-compare-summary">{summary.join(' ')}</Notice>
  return (
    <div className="flex flex-col gap-1">
      <ol className="flex flex-col" data-testid="plan-compare-changes">
        {changes.map((change, index) => (
          <li key={index}>
            <button
              type="button"
              data-testid="plan-compare-change"
              aria-pressed={picked === change}
              onClick={() => onPick(picked === change ? null : change)}
              className={cn(
                'rounded-control hover:bg-hover focus-visible:ring-ring flex min-h-9 w-full items-baseline gap-2 px-2 py-1.5 text-left text-sm outline-none focus-visible:ring-2 pointer-coarse:min-h-11',
                picked === change && 'bg-pressed',
              )}
            >
              <span className="text-muted-foreground w-5 shrink-0 text-xs tabular-nums">{index + 1}</span>
              <span>{change.label}</span>
            </button>
          </li>
        ))}
      </ol>
      {minor.length > 0 && <Notice testId="plan-compare-minor">{t('planCompare.minor', { count: minor.length })}</Notice>}
    </div>
  )
}
