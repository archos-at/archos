'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { ShapeElement } from '@/lib/bim/model-shape-wire'
import { cn } from '@/lib/utils'
import { AskAbout } from '../host/ask-about'
import { callTool, tellAssistant } from '../host/call-tool'
import { Notice, Unreadable, Waiting, type HostApp, type ViewProps } from '../host/host-app'
import { cssOf, MARK_INKS } from './building-inks'
import { BuildingStage } from './building-stage'
import { useModelWords } from './model-words'
import { factsOfResult, modelOfResult, plainType, type ElementGroup, type Fact, type ModelAnswer, type NamedElement, type Standing } from './model-of-result'

export function ModelView({ app, result, hostContext }: ViewProps) {
  const answer = useMemo(() => (result ? modelOfResult(result) : null), [result])
  if (!result) return <Waiting />
  if (!answer) return <Unreadable />
  return <Model key={answer.modelId} app={app} answer={answer} hostContext={hostContext} />
}

const WORST_FIRST: readonly Standing[] = ['shown', 'unknown', 'fail']

/** Each element once: one that fails anywhere is a failing element, whatever else the answer says of it. */
function markedIn(groups: readonly ElementGroup[]): Map<string, NamedElement> {
  const marked = new Map<string, NamedElement>()
  for (const element of groups.flatMap((group) => group.elements)) {
    const held = marked.get(element.globalId)
    if (!held || WORST_FIRST.indexOf(element.standing) > WORST_FIRST.indexOf(held.standing)) marked.set(element.globalId, element)
  }
  return marked
}

const fromShape = (element: ShapeElement): NamedElement => ({
  globalId: element.globalId ?? '',
  name: element.name ?? null,
  storey: element.storey ?? null,
  type: element.ifcType,
  says: null,
  area: null,
  standing: 'shown',
})

function Model({ app, answer, hostContext }: { app: HostApp; answer: ModelAnswer; hostContext: ViewProps['hostContext'] }) {
  const t = useTranslations(mcpAppsCopy)
  const [picked, setPicked] = useState<NamedElement | null>(null)
  const [storey, setStorey] = useState<string | null>(null)
  const [undrawn, setUndrawn] = useState(false)
  const marked = useMemo(() => markedIn(answer.groups), [answer.groups])
  const onUndrawn = useCallback(() => setUndrawn(true), [])
  const fullscreen = hostContext?.displayMode === 'fullscreen'
  const mayEnlarge = hostContext?.availableDisplayModes?.includes('fullscreen') ?? false

  const pick = (element: NamedElement | null) => {
    setPicked(element)
    if (!element) return
    void tellAssistant(
      app,
      `The person picked "${element.name ?? plainType(element.type ?? '')}" (GlobalId ${element.globalId}${element.storey ? `, storey ${element.storey}` : ''}) in the building model "${answer.file}" (model ${answer.modelId}).`,
    )
  }
  const pickShape = (element: ShapeElement | null) => {
    if (!element?.globalId) return pick(null)
    pick(marked.get(element.globalId) ?? fromShape(element))
  }

  return (
    <div className="flex flex-col gap-4">
      <Headline answer={answer} />
      <div className={cn('grid gap-4', fullscreen && 'md:grid-cols-[minmax(0,1fr)_22rem]')}>
        {undrawn ? (
          <Notice testId="model-undrawn">{t('modelView.undrawn')}</Notice>
        ) : (
          <BuildingStage
            app={app}
            modelId={answer.modelId}
            file={answer.file}
            dark={hostContext?.theme === 'dark'}
            marked={marked}
            picked={picked?.globalId ?? null}
            storey={storey}
            onStorey={(name) => {
              setStorey(name)
              setPicked(null)
            }}
            onPick={pickShape}
            onUndrawn={onUndrawn}
            fullscreen={fullscreen}
            onEnlarge={mayEnlarge ? () => void app.requestDisplayMode({ mode: fullscreen ? 'inline' : 'fullscreen' }) : null}
          />
        )}
        <div className="flex min-w-0 flex-col gap-5">
          {picked && <Picked key={picked.globalId} app={app} answer={answer} element={picked} />}
          {answer.groups.map((group) => (
            <Group key={group.key} group={group} areaUnit={answer.areaUnit} picked={picked?.globalId ?? null} onPick={(element) => pick(picked?.globalId === element.globalId ? null : element)} />
          ))}
        </div>
      </div>
    </div>
  )
}

function Headline({ answer }: { answer: ModelAnswer }) {
  const t = useTranslations(mcpAppsCopy)
  const words = useModelWords(answer.areaUnit)
  const { kind, failed, undecided, rooms, groups, summary, file } = answer
  const title = {
    check: failed > 0 ? t('modelView.failing', { count: failed }) : t('modelView.allMet'),
    rooms: rooms ? t('modelView.rooms', { count: rooms.count, area: rooms.area === null ? '–' : words.area(rooms.area) }) : file,
    elements: t('modelView.found', { count: groups.reduce((sum, group) => sum + group.total, 0) }),
    facts: file,
  }[kind]
  return (
    <header className="flex flex-col gap-1">
      <h1 className="text-page-title font-medium text-balance" data-testid="model-headline">
        {title}
      </h1>
      <p className="text-muted-foreground text-sm text-pretty">
        {kind === 'check' ? [undecided > 0 && `${t('modelView.undecided', { count: undecided })}.`, t('modelView.checkNote')].filter(Boolean).join(' ') : kind === 'facts' ? summary : file}
      </p>
    </header>
  )
}

const FIRST_ROWS = 5

function Group({ group, areaUnit, picked, onPick }: { group: ElementGroup; areaUnit: string; picked: string | null; onPick: (element: NamedElement) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const words = useModelWords(areaUnit)
  const [all, setAll] = useState(false)
  const { title, note: told, area, standing, elements, total } = group
  const note = told ?? (area === null ? null : words.area(area))
  const saysOf = (element: NamedElement) => element.says ?? (element.area === null ? null : words.area(element.area))
  const rows = all ? elements : elements.slice(0, FIRST_ROWS)
  return (
    <section className="flex flex-col gap-1.5" data-testid="model-group">
      {title && (
        <header className="flex items-baseline gap-2 px-2">
          <span role="img" aria-label={t(`modelView.status.${standing}`)} className="size-2 shrink-0 rounded-full" style={{ backgroundColor: cssOf(MARK_INKS[standing]) }} />
          <h2 className="min-w-0 text-sm font-medium text-pretty">
            {title}
            {note && <span className="text-muted-foreground block text-xs font-normal">{note}</span>}
          </h2>
        </header>
      )}
      <ul className="flex flex-col">
        {rows.map((element, index) => (
          <li key={`${element.globalId}-${index}`}>
            <button
              type="button"
              data-testid="model-element"
              aria-pressed={picked === element.globalId}
              onClick={() => onPick(element)}
              className={cn('rounded-control hover:bg-hover flex w-full items-baseline justify-between gap-4 px-2 py-1.5 text-left text-sm transition-colors duration-quick pointer-coarse:py-3', FOCUS_RING, picked === element.globalId && 'bg-desk')}
            >
              <span className="min-w-0 break-words">
                {element.name || t('modelView.unnamed')}
                {element.storey && element.storey !== title && <span className="text-muted-foreground"> · {element.storey}</span>}
              </span>
              {saysOf(element) && <span className="text-muted-foreground max-w-[45%] shrink-0 text-right text-xs tabular-nums">{saysOf(element)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {rows.length < elements.length ? (
        <Button variant="secondary" size="sm" className="ml-2 self-start" data-testid="model-group-all" onClick={() => setAll(true)}>
          {t('modelView.all', { count: elements.length })}
        </Button>
      ) : (
        total > elements.length && <p className="text-muted-foreground px-2 text-xs">{t('modelView.more', { shown: elements.length, count: total })}</p>
      )}
    </section>
  )
}

/** What the model publishes about the element the person picked, and the question it raises. */
function Picked({ app, answer, element }: { app: HostApp; answer: ModelAnswer; element: NamedElement }) {
  const t = useTranslations(mcpAppsCopy)
  const words = useModelWords(answer.areaUnit)
  const [facts, setFacts] = useState<Fact[] | null>(null)
  const { modelId, file } = answer
  const { globalId, name, storey, type, area, standing } = element
  const says = element.says ?? (area === null ? null : words.area(area))
  useEffect(() => {
    let current = true
    void callTool(app, 'model-view-element', { modelId, op: 'element', globalId })
      .then(factsOfResult, () => [])
      .then((read) => current && setFacts(read))
    return () => {
      current = false
    }
  }, [app, modelId, globalId])
  const known = type ? words.type(type) : null
  return (
    <section className="bg-desk rounded-surface flex flex-col gap-3 p-4" aria-live="polite" data-testid="model-picked">
      <header className="text-sm">
        <h2 className="font-medium break-words">{name || known || t('modelView.unnamed')}</h2>
        <p className="text-muted-foreground text-xs">{[known, storey].filter(Boolean).join(', ')}</p>
      </header>
      {says && <p className={cn('text-sm text-pretty', standing === 'fail' && 'text-error')}>{says}</p>}
      {facts === null ? (
        <span aria-hidden className="bg-pressed rounded-inline h-4 w-2/3 animate-skeleton-shimmer motion-reduce:animate-none" />
      ) : facts.length === 0 ? (
        <Notice>{t('modelView.noFacts')}</Notice>
      ) : (
        <dl aria-label={t('modelView.facts')} className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-2 text-xs">
          {facts.map(words.fact).map((fact) => (
            <div key={fact.name} className="min-w-0">
              <dt className="text-muted-foreground break-words">{fact.name}</dt>
              <dd className="font-medium break-words tabular-nums">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <div>
        <AskAbout app={app} question={t('modelView.askAbout', { name: name ?? known ?? '', type: known ?? '–', storey: storey ?? '–', globalId, file, reading: says ?? '' })} />
      </div>
    </section>
  )
}
