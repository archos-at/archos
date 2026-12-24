'use client'

import { useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'
import { AskAbout } from '../host/ask-about'
import { Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { WHOLE_SHEET } from '../host/zoom'
import { metresOf, shareOf, squareMetresOf } from './figures'
import { askedOf, askedSetback, nearestSetbacks, textOfResult, type Asked, type Parcel, type SitePlan } from './plan-of-result'
import { SiteSheet } from './site-sheet'
import { TrySetback } from './try-setback'
import { useSitePlan } from './use-site-plan'

const FIRST_PARCELS = 8

export function SitePlanView({ result, ...view }: ViewProps) {
  return result ? <Site {...view} result={result} /> : <Waiting />
}

function Site({ app, input, result, hostContext }: ViewProps & { result: CallToolResult }) {
  const t = useTranslations(mcpAppsCopy)
  const [zoom, setZoom] = useState(WHOLE_SHEET)
  const { shown, wanted, failed, ask } = useSitePlan(app, input, result)
  if (!shown) return <AsText result={result} />
  const { plan } = shown
  const asked = askedOf(shown.input)
  const { between: _between, parcels: _parcels, ...kept } = shown.input
  const open = ({ number }: Parcel) => {
    setZoom(WHOLE_SHEET)
    const { setbacks: _setbacks, ...sameSite } = kept
    void ask({ ...sameSite, operation: asked.setback_m == null ? 'parcel' : 'buildable', parcel: number }, () => `The person opened parcel ${number} in the site plan.`)
  }
  const trySetback = (metres: number) =>
    void ask(
      { ...kept, operation: 'buildable', parcel: plan.subject?.number, setback_m: metres },
      (next) => `The person tried a setback of ${metres} m on every side of parcel ${next.subject?.number}: ${next.buildable?.areaM2} m² remain. The figure is their trial, not a rule.`,
    )
  const setbacks = nearestSetbacks(plan.subject?.setbacks ?? [])
  const gaps = plan.distance
    ? [{ ...plan.distance, key: 'between', short: false }]
    : setbacks.filter(({ neighbour, metres }) => neighbour && metres > 0).map((setback) => ({ ...setback, key: setback.neighbour, short: isShort(asked, setback) }))
  const fullscreen = hostContext?.displayMode === 'fullscreen'
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-page-title font-medium text-balance">
        <Title plan={plan} asked={asked} />
      </h1>
      <div className={cn('grid gap-4', fullscreen && 'md:grid-cols-[minmax(0,1fr)_22rem]')}>
        <SiteSheet app={app} hostContext={hostContext} plan={plan} gaps={gaps} busy={wanted !== null} onParcel={open} zoom={zoom} onZoom={setZoom} />
        <div className="flex min-w-0 flex-col gap-4">
          {plan.subject ? (
            <>
              <Figures plan={plan} subject={plan.subject} />
              <TrySetback metres={askedOf(wanted ?? shown.input).setback_m ?? null} busy={wanted !== null} onTry={trySetback} />
              <Neighbours plan={plan} subject={plan.subject} asked={asked} onOpen={open} />
            </>
          ) : (
            <Parcels parcels={plan.parcels} onOpen={open} />
          )}
          <Arrival>
            {failed && (
              <p role="alert" className="text-destructive text-sm">
                {t('sitePlan.failed')}
              </p>
            )}
          </Arrival>
          {plan.subject && (
            <div>
              <AskAbout app={app} question={t('sitePlan.ask', { number: plan.subject.number })} />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

const isShort = (asked: Asked, { neighbour, metres }: { neighbour: string; metres: number }): boolean => {
  const least = askedSetback(asked, neighbour)
  return least !== null && metres < least
}

function AsText({ result }: { result: CallToolResult }) {
  const text = textOfResult(result)
  return text ? <p className="text-sm whitespace-pre-line" data-testid="site-text">{text}</p> : <Unreadable />
}

function Title({ plan: { subject, buildable, distance, parcels, buildings }, asked }: { plan: SitePlan; asked: Asked }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  if (distance) return t('sitePlan.distance', { from: asked.between[0] ?? '?', to: asked.between[1] ?? '?', value: metresOf(distance.metres, locale) })
  if (!subject) return t('sitePlan.site', { parcels: parcels.length, buildings: buildings.length })
  if (buildable?.areaM2 === 0) return t('sitePlan.nothingLeft', { number: subject.number })
  if (buildable && buildable.areaM2 !== null) return t('sitePlan.buildable', { number: subject.number, value: squareMetresOf(buildable.areaM2, locale) })
  return t('sitePlan.parcel', { number: subject.number, value: squareMetresOf(subject.areaM2, locale) })
}

type Subject = NonNullable<SitePlan['subject']>

function Figures({ plan: { buildable }, subject: { areaM2, builtM2 } }: { plan: SitePlan; subject: Subject }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const area = (value: number) => squareMetresOf(value, locale)
  const withShare = (value: number) => t('sitePlan.withShare', { value: area(value), share: shareOf(value, areaM2, locale) })
  const rows: Array<[string, string, string?]> = [
    [t('sitePlan.area'), area(areaM2)],
    [t('sitePlan.built'), withShare(builtM2)],
  ]
  if (buildable && buildable.areaM2 !== null) rows.push([t('sitePlan.inside'), withShare(buildable.areaM2)])
  if (buildable && buildable.footprintLimitM2 !== null) {
    const left = buildable.footprintLimitM2 - builtM2
    rows.push([t('sitePlan.footprintLimit'), area(buildable.footprintLimitM2), t(left < 0 ? 'sitePlan.over' : 'sitePlan.left', { value: area(Math.abs(left)) })])
  }
  if (buildable && buildable.floorLimitM2 !== null) rows.push([t('sitePlan.floorLimit'), area(buildable.floorLimitM2)])
  return (
    <dl className="divide-border flex flex-col divide-y text-sm" data-testid="site-figures">
      {rows.map(([name, value, note]) => (
        <div key={name} className="flex items-baseline justify-between gap-4 py-2">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="text-right font-medium tabular-nums">
            {value}
            {note && <span className="text-muted-foreground block text-xs font-normal">{note}</span>}
          </dd>
        </div>
      ))}
    </dl>
  )
}

interface RowProps {
  name: string
  value: string
  note?: string
  short?: boolean
  onOpen: (() => void) | null
}

function Row({ name, value, note, short = false, onOpen }: RowProps) {
  const inside = (
    <>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium break-words">{name}</span>
        {note && <span className="text-muted-foreground text-xs">{note}</span>}
      </span>
      <span className={cn('flex shrink-0 items-center gap-1 tabular-nums', short && 'text-destructive font-medium')}>
        {short && <TriangleAlert aria-hidden className="size-3.5" />}
        {value}
      </span>
    </>
  )
  const shape = 'rounded-surface flex w-full items-baseline justify-between gap-4 p-3 text-left text-sm'
  if (!onOpen) return <div className={shape}>{inside}</div>
  return (
    <button type="button" data-testid="site-parcel-open" onClick={onOpen} className={cn(shape, 'hover:bg-hover transition-colors duration-quick', FOCUS_RING)}>
      {inside}
    </button>
  )
}

function Neighbours({ plan, subject, asked, onOpen }: { plan: SitePlan; subject: Subject; asked: Asked; onOpen: (parcel: Parcel) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const nearest = new Map(nearestSetbacks(subject.setbacks).map((setback) => [setback.neighbour, setback]))
  const rows = subject.edges.toSorted((a, b) => (nearest.get(a.neighbour)?.metres ?? Infinity) - (nearest.get(b.neighbour)?.metres ?? Infinity) || 0)
  return (
    <section className="flex flex-col gap-1">
      <h2 className="text-muted-foreground px-3 text-xs font-medium">{t(nearest.size > 0 ? 'sitePlan.setbacks' : 'sitePlan.neighbours')}</h2>
      <ul data-testid="site-neighbours">
        {rows.map(({ neighbour, metres }) => {
          const setback = nearest.get(neighbour)
          const parcel = plan.parcels.find((one) => one.number === neighbour)
          return (
            <li key={neighbour}>
              <Row
                name={neighbour || t('sitePlan.edge')}
                note={t('sitePlan.boundary', { value: metresOf(metres, locale) })}
                value={setback ? metresOf(setback.metres, locale) : ''}
                short={setback ? isShort(asked, setback) : false}
                onOpen={parcel ? () => onOpen(parcel) : null}
              />
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function Parcels({ parcels, onOpen }: { parcels: readonly Parcel[]; onOpen: (parcel: Parcel) => void }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const [all, setAll] = useState(false)
  const shown = all ? parcels : parcels.slice(0, FIRST_PARCELS)
  if (parcels.length === 0) return null
  return (
    <>
      <ul data-testid="site-parcels">
        {shown.map((parcel) => (
          <li key={parcel.number}>
            <Row name={parcel.number} value={squareMetresOf(parcel.areaM2, locale)} onOpen={() => onOpen(parcel)} />
          </li>
        ))}
      </ul>
      {shown.length < parcels.length && (
        <Button variant="secondary" size="sm" className="self-start" data-testid="site-parcels-all" onClick={() => setAll(true)}>
          {t('sitePlan.all', { count: parcels.length })}
        </Button>
      )}
    </>
  )
}
