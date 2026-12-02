import {
  roomScheduleComparePath,
  roomScheduleComparisonSchema,
  type RoomScheduleCompareBody,
  type RoomScheduleComparison,
} from './room-schedule-compare-wire'

export type CompareFetch = (path: string, init?: RequestInit) => Promise<Response>

export class RoomScheduleCompareError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null
  ) {
    super(`Room schedule comparison failed with ${status}`)
    this.name = 'RoomScheduleCompareError'
  }
}

const reasonOf = (answer: unknown): string | null => {
  const details = (answer as { details?: { reason?: unknown } } | null)?.details
  return typeof details?.reason === 'string' ? details.reason : null
}

export async function compareWithRoomSchedule(
  projectId: string,
  body: RoomScheduleCompareBody,
  run: CompareFetch = (path, init) => fetch(path, init)
): Promise<RoomScheduleComparison> {
  const response = await run(roomScheduleComparePath(projectId), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const answer: unknown = await response.json().catch(() => null)
  if (!response.ok) throw new RoomScheduleCompareError(response.status, reasonOf(answer))
  const parsed = roomScheduleComparisonSchema.safeParse(answer)
  const documents = (answer as { documents?: unknown } | null)?.documents
  if (!parsed.success || typeof documents !== 'object' || documents === null) {
    throw new RoomScheduleCompareError(502, 'unreadable_answer')
  }
  return { ...parsed.data, documents: documents as Record<string, string> }
}
