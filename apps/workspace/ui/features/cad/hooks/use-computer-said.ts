'use client'

import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadDeviceView } from '@/lib/cad/wire'

export interface ComputerSaid {
  title: string
  beside: string
}

/** What it says on the lid comes first; the network name only tells two alike apart. */
export function useComputerSaid(): (computer: Pick<CadDeviceView, 'model' | 'platform' | 'name'>) => ComputerSaid {
  const t = useTranslations(cadCopy)
  return ({ model, platform, name }) => {
    const system = platform === 'windows' || platform === 'macos' ? t(`install.system.${platform}`) : null
    const kind = platform === 'windows' || platform === 'macos' ? t(`connect.deviceOf.${platform}`) : t('connect.device')
    const network = name && t('connect.networkName', { name })
    return { title: model ?? kind, beside: [model && system, network].filter(Boolean).join(' · ') }
  }
}
