import { useLocale, useTranslations, type Translator } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { ModelAnswers, ModelCopyMoment, ModelCopyStanding } from '@/lib/cad/states/state-wire'
import { formatMomentNamingToday } from '@/lib/format'

export interface CopyStandingWords {
  version: string
  stopped: string | null
  since: string | null
  answers: string | null
}

function answersText(answers: ModelAnswers, t: Translator, when: (moment: ModelCopyMoment) => string): string {
  switch (answers.kind) {
    case 'newest':
      return t('sharing.answers.newest')
    case 'earlier':
      return t(`sharing.answers.${answers.newer}`, { when: when(answers) })
    case 'by-hand':
      return t('sharing.answers.byHand')
    case 'not-read':
      return t('sharing.answers.notRead')
  }
}

/** The standing of a model's copy in words, the same wherever it is told. */
export function useCopyStanding(): (standing: ModelCopyStanding) => CopyStandingWords {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const time = (at: string): string => formatMomentNamingToday(at, locale)
  const when = ({ at, by }: ModelCopyMoment): string => [time(at), by].filter(Boolean).join(', ')
  return ({ newest, copying, answers }) => {
    const held = answers.kind === 'by-hand' || newest !== null
    const version =
      answers.kind === 'by-hand'
        ? t('sharing.version.byHand', { when: when(answers) })
        : newest
          ? t(copying.kind === 'on' ? 'sharing.version.newest' : 'sharing.version.last', { when: when(newest) })
          : t('sharing.none')
    if (copying.kind === 'on') {
      return { version, stopped: null, since: t('sharing.onSince', { time: time(copying.since) }), answers: held ? answersText(answers, t, when) : null }
    }
    if (copying.kind === 'office-off') return { version, stopped: t('sharing.off'), since: null, answers: held ? answersText(answers, t, when) : null }
    if (copying.kind === 'not-sent') return { version, stopped: t('sharing.notSent'), since: null, answers: held ? answersText(answers, t, when) : null }
    return {
      version,
      stopped: t('sharing.stopped', { when: when({ at: copying.since, by: copying.by }) }),
      since: copying.by ? t('sharing.offSinceBy', { time: time(copying.since), name: copying.by }) : t('sharing.offSince', { time: time(copying.since) }),
      answers: held ? answersText(answers, t, when) : null,
    }
  }
}
