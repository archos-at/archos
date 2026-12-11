import { UpstreamError } from '@/lib/api/errors'

const stringField = (value: unknown, key: string): string | undefined => {
  const field =
    typeof value === 'object' && value !== null
      ? (value as Record<string, unknown>)[key]
      : undefined
  return typeof field === 'string' && field ? field : undefined
}

export function measuringServiceUnreachable(operation: string, error: unknown): UpstreamError {
  const name = stringField(error, 'name')
  const cause =
    typeof error === 'object' && error !== null ? (error as { cause?: unknown }).cause : undefined
  const upstream = new UpstreamError(
    name === 'TimeoutError'
      ? 'The measuring service did not answer in time'
      : 'The measuring service could not be reached',
    { operation, code: stringField(cause, 'code') ?? name ?? null }
  )
  upstream.cause = error
  return upstream
}
