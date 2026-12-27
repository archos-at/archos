import type { Translator } from '@/i18n/translate'
import type { InboxAsker } from './inbox-askers'

const SPELLED_OUT_TO = 12

/** Who waits, and with how many requests where those outnumber the people the bell counts. */
export function headlineOf(askers: readonly InboxAsker[], t: Translator): string {
  if (askers.length === 0) return t('inbox.head.nobody')
  const matters = askers.reduce((sum, asker) => sum + asker.matters.length, 0)
  const more = matters > askers.length
  if (askers.length === 1) {
    const name = askers[0].userId === null ? t('mentions.picker.agentName') : (askers[0].name ?? t('inbox.unknownActor'))
    return more ? t('inbox.head.oneWithMatters', { name, matters }) : t('inbox.head.one', { name })
  }
  const count = askers.length <= SPELLED_OUT_TO ? t(`inbox.head.numbers.${askers.length}`) : askers.length
  return more ? t('inbox.head.manyWithMatters', { count, matters }) : t('inbox.head.many', { count })
}
