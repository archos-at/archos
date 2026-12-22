import { isZdrPolicyRefusal } from '@/lib/model-config/zdr-refusal'
import type { ErrorCode } from '../types'

export { isZdrPolicyRefusal }

const RUN_ERROR_CODES: Record<string, ErrorCode> = {
  workflow_error: 'agent.workflow_error',
  auth_error: 'auth.session_expired',
  interaction_expired: 'agent.response_interrupted',
}

const UNEXPECTED_FAILURE = 'The assistant hit an unexpected error while handling your request. Please try again.'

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
  return error.message === UNEXPECTED_FAILURE ? { code } : { code, message: error.message }
}
