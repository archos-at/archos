import { ApiRequestError } from '@/adapters/api/api-error'

export const SIGN_IN_PROBLEMS = [
  'declined',
  'lapsed',
  'failed',
  'unreachable',
  'issuer-mismatch',
  'key-refused',
  'app-refused',
  'registered-app',
  'key',
  'unread',
] as const
export type SignInProblem = (typeof SIGN_IN_PROBLEMS)[number]

export function problemFrom(value: string | null): SignInProblem | null {
  return SIGN_IN_PROBLEMS.find((problem) => problem === value) ?? null
}

const PROBLEM_OF_REASON: Readonly<Record<string, SignInProblem>> = {
  'connector-unreachable': 'unreachable',
  'connector-issuer-mismatch': 'issuer-mismatch',
  'connector-signed-out': 'key-refused',
}

export const problemOf = (error: unknown): SignInProblem =>
  (error instanceof ApiRequestError && error.reason && PROBLEM_OF_REASON[error.reason]) || 'failed'
