import { messagesInAnyLocale, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { ChatMessage } from '../types'
import type { StoredAction } from '@/lib/conversations/message-provenance'
import { operationWording } from './workspace-operations'

const READ = 'cad-read'
const SHOW = 'cad-show'
const SELECTION = 'selected'
const CLEARED = 'clear'
const COMMANDS = 'commands'

const KNOWN_TYPES = new Set(Object.keys(messagesInAnyLocale(chatCopy).thinking.work.openModel.types))

export const isOpenModelCall = (action: Pick<StoredAction, 'verb' | 'target'>): boolean =>
  action.verb === 'workspace' && (action.target?.startsWith('cad-') ?? false)

/** A call that highlighted nothing did its work and still has nothing to show for it. */
export const asItTurnedOut = (action: StoredAction): StoredAction =>
  action.target === SHOW && action.status === 'ok' && action.query !== CLEARED && action.counts?.items === 0
    ? { ...action, status: 'empty' }
    : action

const WEIGHED = new Set(Object.keys(messagesInAnyLocale(chatCopy).thinking.work.openModel.weighing))

export function openModelWeighing(t: Translator, action: StoredAction): string | null {
  if (!isOpenModelCall(action) || asItTurnedOut(action).status !== 'ok') return null
  if (action.target === READ) {
    const named = openModelWords(t, action, 'weighing')
    if (named) return named
  }
  const phrase = operationWording(action)?.phrase
  return phrase && WEIGHED.has(phrase) ? t(`thinking.work.openModel.weighing.${phrase}`) : null
}

/** What a step in the open model reads or paints, where the call named it. */
export function openModelWords(t: Translator, action: StoredAction, form: 'doing' | 'done' | 'weighing'): string | null {
  if (!isOpenModelCall(action)) return null
  const words = (key: string, values?: Record<string, string>) => t(`thinking.work.openModel.${key}.${form}`, values)
  if (action.target === SHOW) {
    if (action.query === CLEARED) return words('clears')
    return asItTurnedOut(action).status === 'empty' ? words('showedNothing') : null
  }
  if (action.target !== READ) return null
  if (action.title) return words('looksUp', { property: action.title })
  if (action.query === SELECTION) return words('readsSelection')
  if (action.query === COMMANDS) return words('findsCommand')
  const types = action.query?.split(', ') ?? []
  if (types.length === 0 || !types.every((type) => KNOWN_TYPES.has(type))) return null
  return words('reads', { what: types.map((type) => t(`thinking.work.openModel.types.${type}`)).join(', ') })
}

const isQuestion = (message: ChatMessage): boolean => message.messageType === 'user' || message.role === 'user'

const painted = (action: StoredAction): boolean =>
  action.target === SHOW && action.query !== CLEARED && asItTurnedOut(action).status === 'ok'

const readElements = (action: StoredAction): boolean =>
  action.target === READ && action.status === 'ok' && action.query !== SELECTION && action.query !== COMMANDS

/** Whether the turn this answer ends painted elements of the open model, or read some it can show. */
export function answerHasModelElements(messages: readonly ChatMessage[], answerId: string): boolean {
  const at = messages.findLastIndex((message) => message.id === answerId)
  const question = messages.slice(0, Math.max(at, 0)).findLast(isQuestion)
  return question?.thinkingSteps?.some(({ action }) => action !== undefined && action !== null && (painted(action) || readElements(action))) ?? false
}
