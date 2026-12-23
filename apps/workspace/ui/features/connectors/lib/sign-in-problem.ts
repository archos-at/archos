import { ApiRequestError } from '@/adapters/api/api-error'

export const SIGN_IN_PROBLEMS = ['declined', 'lapsed', 'failed', 'unreachable', 'key-refused', 'registered-app', 'unread'] as const
export type SignInProblem = (typeof SIGN_IN_PROBLEMS)[number]

export function problemFrom(value: string | null): SignInProblem | null {
  return SIGN_IN_PROBLEMS.find((problem) => problem === value) ?? null
}

export function problemOf(error: unknown): SignInProblem {
  const reason = error instanceof ApiRequestError ? error.reason : null
  if (reason === 'connector-unreachable') return 'unreachable'
  return reason === 'connector-signed-out' ? 'key-refused' : 'failed'
}
