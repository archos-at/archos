import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CopyStand } from '@/lib/cad/states/state-wire'
import { formatMomentNamingToday } from '@/lib/format'

export interface CopyStandWords {
  version: string
  /** That no newer version follows, since when and by whom; null while copies come. */
  stopped: string | null
}

/** How the copy of a model stands, in the same words wherever its version is named. */
export function useCopyStand(): (copy: CopyStand) => CopyStandWords {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const when = ({ at, by }: { at: string; by: string | null }): string =>
    [formatMomentNamingToday(at, locale), by].filter(Boolean).join(', ')
  return ({ at, by, sharing, switchedOff }) => {
    if (sharing === 'on') return { version: t('sharing.version.newest', { when: when({ at, by }) }), stopped: null }
    const version = t('sharing.version.last', { when: when({ at, by }) })
    if (sharing === 'off') return { version, stopped: t('sharing.off') }
    return { version, stopped: switchedOff ? t('sharing.stopped', { when: when(switchedOff) }) : t('sharing.paused') }
  }
}
