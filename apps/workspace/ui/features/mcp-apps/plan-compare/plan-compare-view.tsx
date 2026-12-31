'use client'

import { useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { Check, ChevronLeft, ChevronRight } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { PlaceDot } from '@/components/ui/place-dot'
import { FOCUS_RING_INSET } from '@/components/ui/focus-ring'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { FileNameIndexNotes } from '@/features/documents/file-name-index-note'
import type { CompareRegion } from '@/lib/documents/revision-compare-types'
import { callTool, pictureOf, ToolRefusal, tellAssistant } from '../host/call-tool'
import { EnlargeButton } from '../host/enlarge-button'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { ZoomControls } from '../host/sheet-stage'
import { useGlidingZoom } from '../host/use-gliding-zoom'
import { WHOLE_SHEET } from '../host/zoom'
import { ChangeActions, NOTHING_NOTED, type ChangeNote } from './change-actions'
import { comparedPageOf, pairOfInput, type ComparedPage, type ComparePair } from './compare-result'
import { InkLegend, lookAt, PlanStage, type CompareMode, type Sheets } from './plan-stage'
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
  if (!result) {
    return (
      <div className="flex flex-col gap-4">
        <Waiting />
        <BlankSheet />
      </div>
    )
  }
  if (!first || !pair) return <Unreadable />
  return <Comparison app={app} first={first} pair={pair} hostContext={hostContext} />
}

function Comparison({ app, first, pair, hostContext }: Pick<ViewProps, 'app' | 'hostContext'> & { first: ComparedPage; pair: ComparePair }) {
  const t = useTranslations(mcpAppsCopy)
  const [shown, setShown] = useState({ page: pair.page, compared: first })
  const [notes, setNotes] = useState<Readonly<Record<string, ChangeNote>>>({})
  const [turning, setTurning] = useState(false)
  const [missing, setMissing] = useState<{ page: number; isBeyond: boolean } | null>(null)
  const [picked, setPicked] = useState<CompareRegion | null>(null)
  const [hovered, setHovered] = useState<CompareRegion | null>(null)
  const { zoom, jump, glide } = useGlidingZoom()
  const [mode, setMode] = useState<CompareMode>('overlay')
  const { compared, page } = shown
  const sheets = useSheets(app, pair, page, zoom.scale > SHARP_UNTIL)

  const pick = (region: CompareRegion | null) => {
    setPicked(region)
    glide(lookAt(region))
  }

  const turnTo = async (next: number) => {
    setTurning(true)
    setMissing(null)
    try {
      const answer = comparedPageOf(await callTool(app, PLAN_COMPARE_TOOLS.compare, { params: { id: pair.newer }, body: { older: pair.older, page: next } }))
      if (!answer) throw new Error('The comparison could not be read')
      setShown({ page: next, compared: answer })
      setPicked(null)
      setHovered(null)
      jump(WHOLE_SHEET)
      void tellAssistant(app, `The person turned the plan comparison of "${answer.newerName}" to page ${next}. Changes there: ${answer.summary.join(' ')}`)
    } catch (error) {
      setMissing({ page: next, isBeyond: next > page && error instanceof ToolRefusal && error.status === 404 })
    } finally {
      setTurning(false)
    }
  }

  const fullscreen = hostContext?.displayMode === 'fullscreen'

  const letGo = ({ key }: KeyboardEvent) => {
    if (key === 'Escape' && picked) pick(null)
  }

  return (
    <div className="flex flex-col gap-4" onKeyDown={letGo}>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h1 className="text-page-title min-w-0 flex-1 font-medium text-balance">
          {compared.changes.length === 0 ? t('planCompare.unchanged') : t('planCompare.title', { count: compared.changes.length + compared.unmarked })}
        </h1>
        <div className="flex items-center">
          <Button variant="ghost" size="icon" data-testid="plan-compare-previous" disabled={turning || page === 1} onClick={() => void turnTo(page - 1)} aria-label={t('planCompare.previousPage')}>
            <ChevronLeft aria-hidden />
          </Button>
          <span className="text-muted-foreground min-w-14 text-center text-xs tabular-nums" aria-live="polite">
            {turning && <span className="sr-only">{t('planCompare.turning')}</span>}
            <span aria-hidden={turning || undefined} className={cn('transition-opacity duration-quick', turning && 'opacity-50')}>
              {t('planCompare.page', { page })}
            </span>
          </span>
          <Button variant="ghost" size="icon" data-testid="plan-compare-next" disabled={turning || missing?.isBeyond} onClick={() => void turnTo(page + 1)} aria-label={t('planCompare.nextPage')}>
            <ChevronRight aria-hidden />
          </Button>
          <EnlargeButton app={app} hostContext={hostContext} />
        </div>
        <p className="text-muted-foreground w-full text-sm text-pretty wrap-anywhere">
          {compared.newerName}
          <br />
          {t('planCompare.against', { name: compared.olderName })}
        </p>
      </header>
      <FileNameIndexNotes found={compared.indexDisagreements} />
      {missing && <Notice testId="plan-compare-missing">{t('planCompare.noPage', { page: missing.page })}</Notice>}
      <div className={cn('grid gap-4', fullscreen && 'md:grid-cols-[minmax(0,1fr)_22rem]')}>
        {sheets.state === 'failed' ? (
          <Notice testId="plan-compare-undrawn">{t('planCompare.undrawn')}</Notice>
        ) : (
          <div className={cn('bg-desk rounded-surface flex min-w-0 flex-col gap-3 self-start p-3 transition-opacity duration-base', turning && 'opacity-60')}>
            {sheets.sheets ? (
              <PlanStage key={page} sheets={sheets.sheets} compared={compared} mode={mode} picked={picked} hovered={hovered} zoom={zoom} onZoom={jump} onPick={pick} onHover={setHovered} onLetGo={() => setPicked(null)} />
            ) : (
              <>
                <BlankSheet />
                <InkLegend />
              </>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <ToggleGroup type="single" segmented value={mode} onValueChange={(value) => value && setMode(value as CompareMode)} aria-label={t('planCompare.mode')}>
                <ToggleGroupItem value="overlay">{t('planCompare.overlay')}</ToggleGroupItem>
                <ToggleGroupItem value="swipe">{t('planCompare.swipe')}</ToggleGroupItem>
              </ToggleGroup>
              <ZoomControls zoom={zoom} onZoom={glide} onWhole={() => pick(null)} />
            </div>
          </div>
        )}
        <Changes key={page} app={app} documentId={pair.newer} page={page} compared={compared} picked={picked} hovered={hovered} notes={notes} onNote={(key, part) => setNotes((held) => ({ ...held, [key]: { ...(held[key] ?? NOTHING_NOTED), ...part } }))} onPick={pick} onHover={setHovered} />
      </div>
    </div>
  )
}

const BlankSheet = () => <div aria-hidden data-testid="plan-stage-loading" className="bg-sheet rounded-control aspect-[1.414] w-full animate-skeleton-shimmer shadow-sm motion-reduce:animate-none" />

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

interface ChangesProps {
  app: ViewProps['app']
  documentId: string
  page: number
  compared: ComparedPage
  picked: CompareRegion | null
  hovered: CompareRegion | null
  notes: Readonly<Record<string, ChangeNote>>
  onNote: (key: string, part: Partial<ChangeNote>) => void
  onPick: (region: CompareRegion | null) => void
  onHover: (region: CompareRegion | null) => void
}

function Changes({ app, documentId, page, compared, picked, hovered, notes, onNote, onPick, onHover }: ChangesProps) {
  const t = useTranslations(mcpAppsCopy)
  const [all, setAll] = useState(false)
  const { changes, minor, unmarked, summary } = compared
  if (changes.length === 0) return <Notice testId="plan-compare-summary">{summary.join(' ')}</Notice>
  const keyOf = (index: number) => `${page}:${index}`
  const rows = all ? changes : changes.slice(0, FIRST_CHANGES)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <ol className="flex flex-col" data-testid="plan-compare-changes">
        {rows.map((change, index) => (
          <li key={index}>
            <button
              type="button"
              data-testid="plan-compare-change"
              aria-pressed={picked === change}
              onClick={() => onPick(picked === change ? null : change)}
              onPointerEnter={({ pointerType }) => pointerType === 'mouse' && onHover(change)}
              onPointerLeave={() => onHover(null)}
              className={cn('rounded-control hover:bg-hover flex min-h-11 w-full items-center gap-3 px-2 py-2 text-left text-sm transition-colors duration-quick', FOCUS_RING_INSET, (picked === change || hovered === change) && 'bg-hover')}
            >
              <PlaceDot mark={index + 1} active={picked === change} />
              <span className="min-w-0 flex-1 text-pretty">{change.label}</span>
              {notes[keyOf(index)]?.step === 'kept' && picked !== change && <Check role="img" aria-label={t('planCompare.kept')} data-testid="plan-compare-kept" className="text-muted-foreground size-4 shrink-0" />}
            </button>
            <Arrival evenly>{picked === change && <ChangeActions note={notes[keyOf(index)] ?? NOTHING_NOTED} onNote={(part) => onNote(keyOf(index), part)} app={app} change={change} number={index + 1} documentId={documentId} page={page} name={compared.newerName} />}</Arrival>
          </li>
        ))}
      </ol>
      {rows.length < changes.length && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="plan-compare-all" onClick={() => setAll(true)}>
          {t('planCompare.all', { count: changes.length })}
        </Button>
      )}
      {minor.length > 0 && <Notice testId="plan-compare-minor">{t('planCompare.minor', { count: minor.length })}</Notice>}
      {unmarked > 0 && <Notice testId="plan-compare-unmarked">{t('planCompare.unmarked', { count: unmarked })}</Notice>}
    </div>
  )
}
