import type { ClientMessage } from '@/adapters/api/wire-v2'
import { PHONE_QUERY } from '@/hooks/phone-on-its-side'

export type AnswerReadIn = NonNullable<Extract<ClientMessage, { message_id: string }>['answer_read_in']>

/** Where the asker will read the answer, as the page knows it when the question goes: null where it cannot look. */
export function answerReadIn(): AnswerReadIn | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null
  if (!window.matchMedia(PHONE_QUERY).matches) return 'wide_screen'
  return window.CadHost === undefined ? 'phone' : 'cad_window'
}
