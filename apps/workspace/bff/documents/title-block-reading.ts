import { revisionRank } from '@/lib/sheets/sheet-index'
import type { TitleBlockBox } from '@/lib/sheets/sheet-wire'
import type { TitleBlockReading } from './sheet-revisions-wire'

export interface PageText {
  text: string
  x: number
  y: number
  w: number
  h: number
}

const BOX_PAD = 0.015
const SAME_LINE = 0.6
const JOIN_GAP = 0.6
const RIGHT_REACH = 25
const BELOW_REACH = 3
const COLUMN_REACH = 20
export const BOTTOM_RIGHT: TitleBlockBox = { x: 0.5, y: 0.6, w: 0.5, h: 0.4 }

const INDEX_LABEL = /(?<![\p{L}\d-])(?:plan[-\s]?)?(?:index|idx|rev(?:ision)?)\b\.?\s*:?/iu
const INDEX_VALUE = /^(?:[A-Za-z]|\d{1,3})$/
const DATE_LABEL = /(?<![\p{L}\d])(?:plandatum|ausgabedatum|datum|date|stand|issued|issue)\b\.?\s*:?/iu

const MONTHS: Record<string, number> = {
  jan: 1, januar: 1, january: 1, jänner: 1, jän: 1,
  feb: 2, februar: 2, february: 2,
  mar: 3, mär: 3, märz: 3, march: 3,
  apr: 4, april: 4,
  may: 5, mai: 5,
  jun: 6, juni: 6, june: 6,
  jul: 7, juli: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, okt: 10, oktober: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, dez: 12, dezember: 12, december: 12,
}

const pad = (value: number) => String(value).padStart(2, '0')

function isoDay(year: number, month: number, day: number): string | null {
  const full = year < 100 ? 2000 + year : year
  if (full < 1990 || full > 2100 || month < 1 || month > 12 || day < 1) return null
  const last = new Date(Date.UTC(full, month, 0)).getUTCDate()
  return day > last ? null : `${full}-${pad(month)}-${pad(day)}`
}

/** The first date a text prints: 2026-11-06, 6.11.2026, 06.11.26, 6 Nov 2026, 6. November 2026. */
export function readDate(text: string): string | null {
  const iso = /(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(text)
  if (iso) return isoDay(Number(iso[1]), Number(iso[2]), Number(iso[3]))
  const dotted = /(?<![\d.])(\d{1,2})\.\s?(\d{1,2})\.\s?(\d{4}|\d{2})(?![\d.])/.exec(text)
  if (dotted) return isoDay(Number(dotted[3]), Number(dotted[2]), Number(dotted[1]))
  const named = /(?<!\d)(\d{1,2})\.?\s+([\p{L}]{3,9})\.?\s+(\d{4}|\d{2})(?!\d)/u.exec(text)
  if (named) {
    const month = MONTHS[named[2].toLowerCase()]
    if (month) return isoDay(Number(named[3]), month, Number(named[1]))
  }
  return null
}

function readIndex(text: string): string | null {
  const token = text.trim().split(/\s+/, 1)[0] ?? ''
  if (!INDEX_VALUE.test(token)) return null
  return /^\d+$/.test(token) ? String(Number(token)) : token.toUpperCase()
}

const centreX = (run: PageText) => run.x + run.w / 2
const centreY = (run: PageText) => run.y + run.h / 2

function inside(run: PageText, box: TitleBlockBox): boolean {
  const left = Math.max(0, box.x - BOX_PAD)
  const top = Math.max(0, box.y - BOX_PAD)
  const right = Math.min(1, box.x + box.w + BOX_PAD)
  const bottom = Math.min(1, box.y + box.h + BOX_PAD)
  return centreX(run) >= left && centreX(run) <= right && centreY(run) >= top && centreY(run) <= bottom
}

export function joinRuns(runs: readonly PageText[]): PageText[] {
  const sorted = [...runs].filter((run) => run.text.trim().length > 0).sort((a, b) => a.y - b.y || a.x - b.x)
  const joined: PageText[] = []
  for (const run of sorted) {
    const last = joined.at(-1)
    const size = Math.max(run.h, last?.h ?? 0)
    if (last && Math.abs(centreY(last) - centreY(run)) <= SAME_LINE * size) {
      const gap = run.x - (last.x + last.w)
      if (gap >= -0.5 * size && gap <= JOIN_GAP * size) {
        const right = Math.max(last.x + last.w, run.x + run.w)
        joined[joined.length - 1] = { ...last, text: `${last.text}${gap > 0.15 * size ? ' ' : ''}${run.text}`, w: right - last.x, h: Math.max(last.h, run.h) }
        continue
      }
    }
    joined.push({ ...run, text: run.text })
  }
  return joined
}

function rightOf(label: PageText, other: PageText): number | null {
  const size = Math.max(label.h, other.h)
  if (Math.abs(centreY(other) - centreY(label)) > SAME_LINE * size) return null
  const gap = other.x - (label.x + label.w)
  return gap >= -0.5 * size && gap <= RIGHT_REACH * size ? gap : null
}

function below(label: PageText, other: PageText, reach: number): number | null {
  const size = Math.max(label.h, other.h)
  const drop = other.y - (label.y + label.h)
  if (drop < -0.3 * size || drop > reach * size) return null
  const overlaps = other.x <= label.x + label.w + size && other.x + other.w >= label.x - size
  return overlaps ? drop : null
}

function nearest(label: PageText, runs: readonly PageText[], distance: (label: PageText, other: PageText) => number | null): PageText[] {
  return runs
    .flatMap((run) => {
      if (run === label) return []
      const away = distance(label, run)
      return away === null ? [] : [{ run, away }]
    })
    .sort((a, b) => a.away - b.away)
    .map(({ run }) => run)
}

function latestIndex(values: readonly string[]): string | null {
  const ranked = values.map((value) => ({ value, rank: revisionRank(value) }))
  const kinds = new Set(ranked.map(({ rank }) => rank?.kind ?? null))
  if (kinds.size !== 1 || kinds.has(null)) return null
  return ranked.reduce((best, next) => ((next.rank?.value ?? 0) > (best.rank?.value ?? 0) ? next : best)).value
}

function labelled(runs: readonly PageText[], label: RegExp, accept: (text: string) => string | null, column: boolean): string | null {
  for (const run of runs) {
    const found = label.exec(run.text)
    if (!found) continue
    const rest = run.text.slice(found.index + found[0].length).trim()
    if (rest) {
      const value = accept(rest)
      if (value) return value
      continue
    }
    if (column) {
      const values = nearest(run, runs, (a, b) => below(a, b, COLUMN_REACH)).flatMap((other) => accept(other.text) ?? [])
      if (values.length > 1) {
        const latest = latestIndex(values)
        if (latest) return latest
      }
      const beside = nearest(run, runs, rightOf).slice(0, 3).flatMap((other) => accept(other.text) ?? [])[0]
      if (beside) return beside
      if (values[0]) return values[0]
      continue
    }
    const near = [...nearest(run, runs, rightOf).slice(0, 3), ...nearest(run, runs, (a, b) => below(a, b, BELOW_REACH)).slice(0, 3)]
    const value = near.flatMap((other) => accept(other.text) ?? [])[0]
    if (value) return value
  }
  return null
}

/** Code and issue date from the page text inside the page map's box; without one, labelled values bottom right. */
export function readTitleBlock(runs: readonly PageText[], box: TitleBlockBox | null): TitleBlockReading {
  const within = joinRuns(runs.filter((run) => inside(run, box ?? BOTTOM_RIGHT)))
  const code = labelled(within, INDEX_LABEL, readIndex, true)
  const dated = labelled(within, DATE_LABEL, readDate, false)
  const dates = box && !dated ? within.flatMap((run) => readDate(run.text) ?? []).sort() : []
  return { code, issuedOn: dated ?? dates.at(-1) ?? null }
}

/** Older: a lower code of the same kind, else, codes equal or not comparable, an earlier issue date. */
export function isOlderTitleBlock(file: TitleBlockReading, current: TitleBlockReading): boolean {
  const fileRank = revisionRank(file.code)
  const currentRank = revisionRank(current.code)
  if (fileRank && currentRank && fileRank.kind === currentRank.kind && fileRank.value !== currentRank.value) {
    return fileRank.value < currentRank.value
  }
  if (file.issuedOn && current.issuedOn) return file.issuedOn < current.issuedOn
  return false
}

export const hasReading = (reading: TitleBlockReading): boolean => reading.code !== null || reading.issuedOn !== null
