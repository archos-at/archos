export class ApiRequestError extends Error {
  readonly status: number
  readonly reason: string | null
  readonly details: Readonly<Record<string, unknown>> | null

  constructor(message: string, status: number, reason: string | null = null, details: Readonly<Record<string, unknown>> | null = null) {
    super(message)
    this.status = status
    this.reason = reason
    this.details = details
  }
}

/** The error a refusing route answers with: `{ error, details? }`, or problem+json with `detail`. */
export async function refusalOf(response: Response, fallback: string): Promise<ApiRequestError> {
  const body = (await response.json().catch(() => null)) as { error?: unknown; detail?: unknown; details?: unknown } | null
  const said = [body?.detail, body?.error].find((value): value is string => typeof value === 'string' && value !== '')
  const details =
    body?.details && typeof body.details === 'object' && !Array.isArray(body.details)
      ? (body.details as Record<string, unknown>)
      : null
  const reason = typeof details?.reason === 'string' ? details.reason : null
  return new ApiRequestError(said ?? `${fallback}: ${response.status}`, response.status, reason, details)
}
