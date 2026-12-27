'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { z } from 'zod'
import { useLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { MeasureResponse, TapeCount, TapeMeasurement, TapeNoNumber } from '@/lib/drawing-tape/wire'
import { cn } from '@/lib/utils'
import { formatRounded, formatScaleRatio, formatTolerance, symbolCountOf, type ReadingNumbers } from '@/features/documents/measured'
import { AskAbout } from '../host/ask-about'
import { Notice, Unreadable, Waiting, type ViewProps } from '../host/host-app'
import { WHOLE_SHEET, zoomOnto } from '../host/zoom'
import { KeepMeasured } from './keep-measured'
import { MeasuredSheet, type Tag } from './measured-sheet'
import { boxOf, measuredOfResult, placeOfInput, rectOf, shapeOf, type Mark, type MeasuredPlace, type Place } from './measured-of-result'
import { RoomList, useRoomRows } from './room-list'

type Shown = Pick<ViewProps, 'app' | 'hostContext'> & { place: MeasuredPlace }

const NO_MARKS: readonly Mark[] = []
const NO_TAGS: readonly Tag[] = []

export function PlanMeasureView({ app, input, result, hostContext }: ViewProps) {
  const answer = useMemo(() => (result ? measuredOfResult(result) : null), [result])
  const place = useMemo(() => placeOfInput(input), [input])
  if (!result) return <Waiting />
  if (!answer || !place) return <Unreadable />
  return <Measured app={app} hostContext={hostContext} place={place} answer={answer} />
}

function Measured({ answer, ...shown }: Shown & { answer: MeasureResponse }) {
  if ('rooms' in answer) return <Rooms {...shown} rooms={answer.rooms} />
  if ('measurement' in answer) return <Reading {...shown} measurement={answer.measurement} />
  if ('count' in answer) return <Count {...shown} count={answer.count} />
  if ('noNumber' in answer) return <NoNumber {...shown} refusal={answer.noNumber} />
  return <Unreadable />
}

interface BesideProps extends Shown {
  marks: readonly Mark[]
  tags?: readonly Tag[]
  title: string
  children: (picked: number | null, pick: (id: number) => void) => ReactNode
  /** The view opens on the one thing measured; a page of rooms opens whole. */
  opensOn?: Mark
}

function Beside({ marks, tags = NO_TAGS, title, children, opensOn, ...shown }: BesideProps) {
  const [picked, setPicked] = useState<number | null>(null)
  const [zoom, setZoom] = useState(() => (opensOn ? zoomOnto(boxOf(opensOn.points)) : WHOLE_SHEET))
  const pick = (id: number) => {
    const next = picked === id ? null : id
    const mark = marks.find((one) => one.id === next)
    setPicked(next)
    setZoom(mark ? zoomOnto(boxOf(mark.points)) : WHOLE_SHEET)
  }
  const fullscreen = shown.hostContext?.displayMode === 'fullscreen'
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-page-title font-medium text-balance">{title}</h1>
      <div className={cn('grid gap-4', fullscreen && 'md:grid-cols-[minmax(0,1fr)_22rem]')}>
        <MeasuredSheet {...shown} marks={marks} tags={tags} picked={picked} onPick={pick} zoom={zoom} onZoom={setZoom} />
        <div className="flex min-w-0 flex-col gap-3">{children(picked, pick)}</div>
      </div>
    </div>
  )
}

function useReadingText() {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  return (reading: ReadingNumbers) => t('planMeasure.withTolerance', { value: formatRounded(reading, locale), tolerance: formatTolerance(reading, locale) })
}

function ScaleLine({ provenance, scaleRatio }: Pick<TapeMeasurement, 'provenance' | 'scaleRatio'>) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  if (provenance === 'printed_figure') return <span>{t('planMeasure.basis.printed_figure')}</span>
  return <span>{t(`planMeasure.basis.${provenance}`, { ratio: scaleRatio ? formatScaleRatio(scaleRatio, locale) : '?' })}</span>
}

const middleOf = (points: readonly Place[]): Place => {
  const { x, y, w, h } = boxOf(points)
  return [x + w / 2, y + h / 2]
}

function Reading({ measurement, ...shown }: Shown & { measurement: TapeMeasurement }) {
  const t = useTranslations(mcpAppsCopy)
  const { locale } = useLocale()
  const says = useReadingText()
  const { points, printedCheck, unit } = measurement
  const differs = printedCheck?.agrees === false
  const tone = differs ? ('differs' as const) : ('plain' as const)
  const room = measurement.room?.join(' ')
  const mark: Mark = { id: 0, points, closed: unit === 'm2', tone }
  const shape = shapeOf(measurement)
  const drawn = points.length >= 2
  const name = room || t(unit === 'm2' ? 'planMeasure.area' : 'planMeasure.length')
  return (
    <Beside
      {...shown}
      marks={drawn ? [mark] : NO_MARKS}
      tags={drawn ? [{ id: 0, at: middleOf(points), seat: 'on', tone, text: formatRounded(measurement, locale) }] : NO_TAGS}
      opensOn={drawn ? mark : undefined}
      title={`${name}: ${says(measurement)}`}
    >
      {() => (
        <>
          <p className="text-muted-foreground flex flex-col gap-0.5 text-sm" data-testid="measured-basis">
            <ScaleLine {...measurement} />
            {measurement.perimeter ? <span>{t('planMeasure.perimeter', { value: formatRounded({ value: measurement.perimeter, low: measurement.perimeter, high: measurement.perimeter + 0.01, unit: 'm' }, locale) })}</span> : null}
          </p>
          {printedCheck && printedCheck.agrees !== null && (
            <p className={cn('text-sm', differs && 'text-destructive font-medium')} data-testid="measured-printed">
              {t(differs ? 'planMeasure.printedDiffers' : 'planMeasure.printedAgrees', { text: printedCheck.text })}
            </p>
          )}
          <div className="flex flex-wrap items-start gap-2">
            {shape && (
              <KeepMeasured
                app={shown.app}
                tool="plan-measure-keep"
                args={{ ...shown.place, shape, x: points[0][0], y: points[0][1], points, body: name, kind: 'hint', proposed: false }}
                label={t('planMeasure.keep')}
                kept={() => ({ shown: t('planMeasure.kept'), told: `The person kept the measurement "${name}: ${says(measurement)}" on page ${shown.place.page} of the document ${shown.place.documentId}.` })}
              />
            )}
            <AskAbout app={shown.app} question={t('planMeasure.askReading', { name, value: says(measurement), page: shown.place.page })} />
          </div>
        </>
      )}
    </Beside>
  )
}

const keptSchema = z.object({ kept: z.number(), skipped: z.array(z.unknown()) })

function Rooms({ rooms, ...shown }: Shown & { rooms: Extract<MeasureResponse, { rooms: unknown }>['rooms'] }) {
  const t = useTranslations(mcpAppsCopy)
  const says = useReadingText()
  const { rows, marks, tags, total } = useRoomRows(rooms)
  if (rows.length === 0) return <Beside {...shown} marks={NO_MARKS} title={t('planMeasure.noRooms')}>{() => <Notice>{t('planMeasure.code.no_room')}</Notice>}</Beside>
  const differing = rows.filter((row) => row.tone === 'differs').length
  const measured = rows.filter((row) => row.room.measurement)
  const scale = measured[0]?.room.measurement
  return (
    <Beside {...shown} marks={marks} tags={tags} title={total ? t('planMeasure.rooms', { count: rows.length, total: says(total) }) : t('planMeasure.roomsOnly', { count: rows.length })}>
      {(picked, pick) => (
        <>
          <p className="text-muted-foreground flex flex-col gap-0.5 text-sm">
            {differing > 0 && <span className="text-destructive font-medium" data-testid="measured-differing">{t('planMeasure.differing', { count: differing })}</span>}
            {scale ? <ScaleLine {...scale} /> : <span>{t('planMeasure.code.uncalibrated')}</span>}
            {measured.length > 0 && measured.length < rows.length && <span>{t('planMeasure.notInTotal', { count: rows.length - measured.length })}</span>}
          </p>
          <RoomList app={shown.app} page={shown.place.page} rows={rows} picked={picked} onPick={pick} />
          {measured.length > 0 && (
            <KeepMeasured
              app={shown.app}
              tool="plan-measure-keep-rooms"
              args={{ ...shown.place, versionId: rooms.versionId ?? null, rooms: measured.map(({ id, name, room }) => ({ index: id, at: room.labelAt, body: name })) }}
              label={t('planMeasure.keepRooms', { count: measured.length })}
              kept={(answer) => {
                const { kept, skipped } = keptSchema.parse(answer.structuredContent)
                return {
                  shown: [t('planMeasure.keptRooms', { count: kept }), ...(skipped.length > 0 ? [t('planMeasure.skippedRooms', { count: skipped.length })] : [])].join(', '),
                  told: `The person kept ${kept} rooms as measurements on page ${shown.place.page} of the document ${shown.place.documentId}; ${skipped.length} were skipped.`,
                }
              }}
            />
          )}
        </>
      )}
    </Beside>
  )
}

function Count({ count, ...shown }: Shown & { count: TapeCount }) {
  const t = useTranslations(mcpAppsCopy)
  const { hits, exampleInLegend, read, notLookedAt, leftOut, unread } = symbolCountOf(count)
  const total = count.pointed && !exampleInLegend ? count.withExample : count.total
  const marks = hits.map(({ box, sure }, id): Mark => ({ id, points: rectOf(box), closed: true, tone: sure ? 'plain' : 'open' }))
  const kind = count.lookedFor ?? count.symbol?.kind ?? t('planMeasure.symbol')
  const missed = leftOut > 0 || unread.length > 0
  const named = count.pointed || count.lookedFor != null
  const none = hits.length === 0 && (!named || read === false || missed)
  const notes = [
    none && !named && t('planMeasure.nothingNamed'),
    none && named && read === false && t('planMeasure.notLookedAtAll'),
    exampleInLegend && t('planMeasure.exampleInLegend'),
    count.unsure.length > 0 && t('planMeasure.unsure', { count: count.unsure.length }),
    notLookedAt > 0 && t('planMeasure.notLookedAt', { count: notLookedAt }),
    unread.length > 0 && t('planMeasure.unreadAreas', { count: unread.length }),
    leftOut > 0 && t('planMeasure.leftOut', { count: leftOut }),
    !none && !missed && count.unsure.length === 0 && t('planMeasure.allSure'),
  ].filter((note) => note !== false)
  const title = none ? t('planMeasure.noCount') : missed ? t('planMeasure.atLeast', { kind, count: total }) : `${kind}: ${total}`
  return (
    <Beside {...shown} marks={marks} title={title}>
      {() => (
        <>
          <div className="text-muted-foreground flex flex-col gap-1.5 text-sm text-pretty" data-testid="measured-count">
            {notes.map((note) => (
              <p key={note}>{note}</p>
            ))}
          </div>
          {!none && <AskAbout app={shown.app} question={t('planMeasure.askCount', { kind, count: total, page: shown.place.page })} />}
        </>
      )}
    </Beside>
  )
}

function NoNumber({ refusal, ...shown }: Shown & { refusal: TapeNoNumber }) {
  const t = useTranslations(mcpAppsCopy)
  return (
    <Beside {...shown} marks={NO_MARKS} title={t('planMeasure.noNumber')}>
      {() => <Notice testId="measured-no-number">{t(`planMeasure.code.${refusal.code}`)}</Notice>}
    </Beside>
  )
}
