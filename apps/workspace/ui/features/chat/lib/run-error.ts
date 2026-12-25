import { isZdrPolicyRefusal } from '@/lib/model-config/zdr-refusal'
import type { ErrorCode } from '../types'

export { isZdrPolicyRefusal }

const RUN_ERROR_CODES: Record<string, ErrorCode> = {
  workflow_error: 'agent.workflow_error',
  auth_error: 'auth.session_expired',
  interaction_expired: 'agent.response_interrupted',
}

/** The server's fixed sentences, each said by the dictionary instead. */
const SERVER_SENTENCES: Partial<Record<string, ErrorCode>> = {
  'The assistant hit an unexpected error while handling your request. Please try again.': 'agent.workflow_error',
  'The answer took too long and was stopped. Please ask again, perhaps more narrowly.': 'agent.answer_timed_out',
  'The AI provider is temporarily at capacity, so no answer could be produced. Please ask again in a minute.':
    'agent.provider_busy',
  'The turn ended without a result.': 'agent.response_interrupted',
}

export interface RunErrorCard {
  code: ErrorCode
  message?: string
  details?: string
}

export function runErrorCard(error: { code: string; message: string } | undefined): RunErrorCard {
  if (!error) return { code: 'agent.response_failed' }
  if (isZdrPolicyRefusal(error.message)) return { code: 'agent.zdr_refused', details: error.message }
  if (error.code === 'access_lost') return { code: 'auth.access_lost' }
  const code = RUN_ERROR_CODES[error.code] ?? 'agent.response_failed'
  if (error.code === 'auth_error') return { code, details: error.message }
  if (error.code === 'interaction_expired') return { code }
  const known = SERVER_SENTENCES[error.message]
  return known ? { code: known } : { code, message: error.message }
}
