import { isRecord } from '@/lib/agent-api/json-record'
import type { CadPiece } from './states/piece'
import type { CadStateSent } from './states/state-wire'

export const FIELDS_SENT_WHEN_ACCEPTED: Readonly<Record<string, readonly string[]>> = { show: ['bringsIntoView'] }

export function inputItReads(kind: string, input: unknown, accepts: readonly string[]): unknown {
  const named = FIELDS_SENT_WHEN_ACCEPTED[kind]
  if (!named || !isRecord(input)) return input
  return Object.fromEntries(Object.entries(input).filter(([field]) => !named.includes(field) || accepts.includes(`${kind}.${field}`)))
}

const TAKES_ACCEPTED = 'takes'
export const PIECE_FIELDS_TAKEN = ['classifications'] as const satisfies readonly (keyof CadPiece)[]
const STATE_FIELDS_TAKEN = ['fileAgeSeconds'] as const satisfies readonly (keyof CadStateSent)[]

export const takesToldTo = (accepts: readonly string[]): { takes?: readonly string[] } =>
  accepts.includes(TAKES_ACCEPTED) ? { takes: [...PIECE_FIELDS_TAKEN.map((field) => `piece.${field}`), ...STATE_FIELDS_TAKEN.map((field) => `state.${field}`)] } : {}
