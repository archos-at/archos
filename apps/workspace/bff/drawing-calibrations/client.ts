import { z } from 'zod'
import { json, request, RequestError, type JsonFetch } from '@/lib/api/json-client'
import {
  REGION_OVERLAPS,
  calibrationListResponseSchema,
  calibrationViewSchema,
  type CalibrationListResponse,
  type CalibrationView,
  type SetCalibrationRequest,
} from './wire'

const defaultFetch: JsonFetch = (path, init) => fetch(path, init)

export function regionOverlap(error: unknown): { overlapping: string | null } | null {
  if (!(error instanceof RequestError) || error.code !== REGION_OVERLAPS) return null
  const overlapping = error.body.overlapping ?? error.details?.overlapping
  return { overlapping: typeof overlapping === 'string' ? overlapping : null }
}

const calibrationResponseSchema = z.object({ calibration: calibrationViewSchema })

export const calibrationsPath = (documentId: string) =>
  `/api/documents/${encodeURIComponent(documentId)}/calibrations`

const LIST_PAGES_MAX = 5

export async function listActiveCalibrations(
  documentId: string,
  options: { page?: number; run?: JsonFetch } = {}
): Promise<CalibrationListResponse> {
  const run = options.run ?? defaultFetch
  const calibrations: CalibrationView[] = []
  let cursor: string | null = null
  let last: CalibrationListResponse | null = null
  for (let read = 0; read < LIST_PAGES_MAX; read += 1) {
    const query = new URLSearchParams({ status: 'active' })
    if (options.page !== undefined) query.set('page', String(options.page))
    if (cursor) query.set('cursor', cursor)
    last = await request(run, `${calibrationsPath(documentId)}?${query.toString()}`, { method: 'GET' }, (value) =>
      calibrationListResponseSchema.parse(value)
    )
    calibrations.push(...last.calibrations)
    cursor = last.nextCursor
    if (!cursor) break
  }
  return { calibrations, nextCursor: cursor, versionId: last?.versionId ?? null, canCalibrate: last?.canCalibrate ?? false }
}

export async function setCalibration(
  documentId: string,
  input: SetCalibrationRequest,
  options: { run?: JsonFetch } = {}
): Promise<CalibrationView> {
  const result = await request(
    options.run ?? defaultFetch,
    calibrationsPath(documentId),
    json('POST', input),
    (value) => calibrationResponseSchema.parse(value)
  )
  return result.calibration
}

export async function withdrawCalibration(
  documentId: string,
  calibrationId: string,
  options: { run?: JsonFetch } = {}
): Promise<CalibrationView> {
  const result = await request(
    options.run ?? defaultFetch,
    `${calibrationsPath(documentId)}/${encodeURIComponent(calibrationId)}/withdraw`,
    { method: 'POST' },
    (value) => calibrationResponseSchema.parse(value)
  )
  return result.calibration
}

export interface CalibrationClient {
  list: (documentId: string) => Promise<CalibrationListResponse>
  set: (documentId: string, input: SetCalibrationRequest) => Promise<CalibrationView>
  withdraw: (documentId: string, calibrationId: string) => Promise<CalibrationView>
}

export const calibrationClient: CalibrationClient = {
  list: (documentId) => listActiveCalibrations(documentId),
  set: (documentId, input) => setCalibration(documentId, input),
  withdraw: (documentId, calibrationId) => withdrawCalibration(documentId, calibrationId),
}
