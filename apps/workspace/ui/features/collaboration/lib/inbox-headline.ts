import type { Translator } from '@/i18n/translate'
import type { InboxAsker } from './inbox-askers'

const SPELLED_OUT_TO = 12

/** Who waits, as the sentence the inbox opens with. */
export function headlineOf(askers: readonly InboxAsker[], t: Translator): string {
  if (askers.length === 0) return t('inbox.head.nobody')
  if (askers.length === 1) return t('inbox.head.one', { name: askers[0].userId === null ? t('mentions.picker.agentName') : (askers[0].name ?? t('inbox.unknownActor')) })
  return t('inbox.head.many', { count: askers.length <= SPELLED_OUT_TO ? t(`inbox.head.numbers.${askers.length}`) : askers.length })
}
