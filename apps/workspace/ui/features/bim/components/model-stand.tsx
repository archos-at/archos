'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useCopyStand, useSharedModel, type CopyStandWords } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatMomentNamingToday } from '@/lib/format'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'

/** Only a version that came from an open model can be compared with it; a file put there by hand claims nothing. */
function followedBy(shared: CadSharedModelView | null): CadSharedModelView | null {
  return shared?.newest && shared.fileShowsNewest ? shared : null
}

/** Whether the drawn version is the newest there is, from when and by whom; a newer one waits here for a press. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { drawn, locale, model: listed, modelId, newer, showNewer, t } = model
  const tCad = useTranslations(cadCopy)
  const standOf = useCopyStand()
  const { shared, known } = useSharedModel(model.projectId, listed?.documentId ?? null, listed?.extractedAt ?? null)
  const filed = drawn?.filed ?? null
  if (!filed || modelId === null) return null
  const coming = newer ?? listed?.newerVersion ?? (drawn?.extractedAt === listed?.extractedAt ? null : 'reading')
  if (!coming && !known) return null
  const source = followedBy(shared)
  const { version, stopped }: CopyStandWords = coming
    ? { version: t('stand.older', { time: [formatMomentNamingToday(filed.at, locale), filed.by].filter(Boolean).join(', ') }), stopped: null }
    : standOf({ ...filed, sharing: source?.sharing ?? 'on', switchedOff: source?.switchedOff ?? null })
  const beside = coming
    ? t(`stand.${coming}`)
    : source && source.current !== null
      ? t(source.current ? 'stand.sameAsOpen' : 'stand.changedSince')
      : source && !stopped
        ? tCad('sharing.origin')
        : null
  return (
    <ViewerSurface className="flex min-w-0 flex-wrap items-center gap-x-2 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={coming ? 'older' : 'current'}>
      <span className="min-w-0 text-pretty" role="status">
        {version}
        {stopped && ` · ${stopped}`}
        {beside && <span className="text-muted-foreground"> · {beside}</span>}
      </span>
      {(newer === 'offered' || newer === 'refused') && (
        <Button type="button" variant="link" size="sm" className="touch-target h-auto p-0 pointer-coarse:h-auto pointer-coarse:min-w-0" onClick={showNewer} data-attr="model-newer-version-show">
          {t(newer === 'offered' ? 'stand.show' : 'stand.showAgain')}
        </Button>
      )}
    </ViewerSurface>
  )
}
