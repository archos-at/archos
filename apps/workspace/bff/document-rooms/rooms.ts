import { ServiceUnavailableError, UpstreamError } from '@/lib/api/errors'
import type { DetectedRoom, MeasureResponse } from '@/lib/drawing-tape/wire'
import type { NewRoom, PageOutcome, StoredRoom } from './repository'
import type { RoomPremise, RoomView } from './wire'

type Place = [number, number]

const SAME_LABEL_PLACE = 0.005
const MAX_REASON = 1000

export function newRoom(room: DetectedRoom): NewRoom {
  return {
    label: room.label ?? null,
    name: room.name ?? null,
    use: room.use ?? null,
    labelAt: room.labelAt,
    outline: room.points,
    alternative: room.alternative ?? [],
    method: room.method ?? null,
    stamp: room.stamp,
    printedArea: room.printedArea,
    stampsInside: room.stampsInside,
    measurement: room.measurement ?? null,
    noNumber: room.noNumber ?? null,
  }
}

const failed = (reason: string): PageOutcome => ({
  state: 'failed',
  scales: [],
  modelRead: false,
  capped: false,
  reason: reason.slice(0, MAX_REASON),
  retryable: false,
})

export function outcomeOf(answer: MeasureResponse | Error): PageOutcome {
  if (answer instanceof Error) {
    const away = answer instanceof UpstreamError || answer instanceof ServiceUnavailableError
    return { ...failed(answer.message), retryable: away }
  }
  if ('rooms' in answer) {
    return {
      state: 'read',
      scales: answer.rooms.scales,
      modelRead: answer.rooms.read ?? false,
      capped: answer.rooms.capped,
      reason: null,
      retryable: false,
    }
  }
  if ('noNumber' in answer) {
    const { code, reason } = answer.noNumber
    if (code === 'scan' || code === 'too_dense') return { ...failed(reason), state: code }
    return failed(reason)
  }
  return failed('The measuring service answered the rooms with something else.')
}

export type PeopleNames = ReadonlyMap<string, { name: string }>

const NOBODY_NAMED: PeopleNames = new Map()

export function roomView(
  { room, correction }: StoredRoom,
  names: PeopleNames = NOBODY_NAMED
): RoomView {
  return {
    id: room.id,
    page: room.page,
    label: room.label,
    name: room.name,
    use: room.use ?? null,
    points: correction?.outline ?? room.outline,
    labelAt: room.labelAt,
    method: room.method ?? null,
    alternative: correction ? [] : room.alternative,
    stamp: room.stamp,
    printedArea: room.printedArea,
    stampsInside: room.stampsInside,
    measurement: correction ? correction.measurement : room.measurement,
    noNumber: correction ? correction.noNumber : room.noNumber,
    revision: room.revision,
    correction: correction
      ? {
          id: correction.id,
          by: correction.createdBy,
          byName: names.get(correction.createdBy)?.name ?? null,
          at: correction.createdAt.toISOString(),
          carried: correction.carriedFrom !== null || correction.carryOutcome !== null,
        }
      : null,
  }
}

function inside([x, y]: Place, outline: readonly Place[]): boolean {
  let within = false
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [xi, yi] = outline[i]
    const [xj, yj] = outline[j]
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) within = !within
  }
  return within
}

export function sameRoom(room: Pick<RoomView, 'label' | 'labelAt' | 'points'>, premise: RoomPremise): boolean {
  if ((room.label ?? null) !== (premise.label ?? null)) return false
  const near = Math.hypot(room.labelAt[0] - premise.labelAt[0], room.labelAt[1] - premise.labelAt[1]) <= SAME_LABEL_PLACE
  return near || (room.points.length >= 3 && inside(premise.labelAt, room.points))
}

export function scaleStateOf(rooms: readonly Pick<NewRoom, 'measurement' | 'noNumber'>[]): string | null {
  for (const room of rooms) {
    const state = room.measurement?.scaleState ?? room.noNumber?.scaleState
    if (state) return state
  }
  return null
}
