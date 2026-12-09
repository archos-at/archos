import 'server-only'
import { ApiError, FileMissingError, FilesUnavailableError, NotFoundError } from '@/lib/api/errors'
import { FilesRefusal } from '@/lib/files/client'

const RANGE_NOT_SATISFIABLE = 416

export function fileOf(held: { fileId: string | null }): string {
  if (held.fileId === null) throw new FileMissingError()
  return held.fileId
}

export function refusalAsApiError(error: unknown, noSuchForm: () => ApiError): unknown {
  if (!(error instanceof FilesRefusal)) return error
  if (error.refused.error === 'no_such_file') return new FileMissingError()
  if (error.refused.error === 'no_such_form') return noSuchForm()
  if (error.status === RANGE_NOT_SATISFIABLE) {
    return new ApiError(RANGE_NOT_SATISFIABLE, 'RANGE_NOT_SATISFIABLE', 'The file has no such byte range')
  }
  if (error.refused.error === 'unavailable') {
    return new FilesUnavailableError()
  }
  return error
}

export async function answered<T>(asked: Promise<T>, noSuchForm: () => ApiError = () => new NotFoundError('File not available')): Promise<T> {
  try {
    return await asked
  } catch (error) {
    throw refusalAsApiError(error, noSuchForm)
  }
}

export async function firstBytes(response: Response, most: number): Promise<Uint8Array> {
  const out = new Uint8Array(most)
  if (!response.body) return out.subarray(0, 0)
  const reader = response.body.getReader()
  let length = 0
  try {
    while (length < most) {
      const { done, value } = await reader.read()
      if (done) break
      const taken = value.subarray(0, most - length)
      out.set(taken, length)
      length += taken.byteLength
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return out.subarray(0, length)
}

const PASSED_ON = ['content-length', 'content-range', 'accept-ranges'] as const

export function passedOn(from: Response, headers: Record<string, string>): Response {
  const out = new Headers(headers)
  for (const name of PASSED_ON) {
    const value = from.headers.get(name)
    if (value !== null) out.set(name, value)
  }
  return new Response(from.body, { status: from.status, headers: out })
}
