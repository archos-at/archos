import 'server-only'

import type { OperationResult } from './dispatch'
import { validationRefusalText } from './door-problem'
import { isRecord } from './json-record'

export function refusal(status: number, code: string, message: string, details?: unknown): OperationResult {
  return { status, ok: false, body: { error: message, code, ...(details === undefined ? {} : { details }) } }
}

export function backendRefusal(status: number, body: unknown): OperationResult {
  const detail = isRecord(body) ? body.detail : undefined
  if (typeof detail === 'string' && detail.trim()) return refusal(status, `http_${status}`, detail)
  const invalid = validationRefusalText(detail)
  if (invalid) return refusal(status, 'invalid_input', invalid)
  if (isRecord(detail) && typeof detail.error === 'string') {
    const said = typeof detail.detail === 'string' ? `: ${detail.detail}` : ''
    return refusal(status, detail.error, `The backend refused the call (${detail.error}${said})`, detail.issues)
  }
  return refusal(status, `http_${status}`, `The backend answered HTTP ${status}`)
}
