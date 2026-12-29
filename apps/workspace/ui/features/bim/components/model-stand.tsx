'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { useCopyStanding, useSharedModel } from '@/features/cad'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatMomentNamingToday } from '@/lib/format'
import { followsOpenModel, type ModelCopyStanding } from '@/lib/cad/states/state-wire'
import type { FiledState } from '@/lib/bim/types'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'

/** Whether the drawn version is the one the model's standing names: the newest copy, or the one put over it by hand. */
const drawsStanding = (filed: FiledState, standing: ModelCopyStanding): boolean =>
  standing.answers.kind === 'by-hand' ? !filed.copied : filed.copied && standing.newest?.at === filed.at

/** Whether the drawn version is the newest there is, in the words of the model's standing; a newer one waits here for a press. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { drawn, locale, model: listed, modelId, newer, showNewer, t } = model
  const tCad = useTranslations(cadCopy)
  const wordsOf = useCopyStanding()
  const { shared, known } = useSharedModel(model.projectId, listed?.documentId ?? null, listed?.extractedAt ?? null)
  const filed = drawn?.filed ?? null
  if (!filed || modelId === null) return null
  const coming = newer ?? listed?.newerVersion ?? (drawn?.extractedAt === listed?.extractedAt ? null : 'reading')
  if (!coming && !known) return null
  const standing = shared?.standing ?? null
  const behind = coming ?? (!standing || drawsStanding(filed, standing) ? null : standing.answers.kind === 'earlier' ? standing.answers.newer : 'reading')
  const when = [formatMomentNamingToday(filed.at, locale), filed.by].filter(Boolean).join(', ')
  const follows = standing !== null && followsOpenModel(standing)
  const { version, stopped } = behind
    ? { version: t('stand.older', { time: when }), stopped: null }
    : standing
      ? wordsOf(standing)
      : { version: tCad('sharing.version.newest', { when }), stopped: null }
  const beside = behind
    ? t(`stand.${behind}`)
    : follows && shared && shared.current !== null
      ? t(shared.current ? 'stand.sameAsOpen' : 'stand.changedSince')
      : follows && !stopped
        ? tCad('sharing.origin')
        : null
  return (
    <ViewerSurface className="arrives flex min-w-0 flex-wrap items-center gap-x-2 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={behind ? 'older' : 'current'}>
      <span className="min-w-0 text-pretty" role="status">
        {version}
        {stopped && ` · ${stopped}`}
        {beside && (
          <span className="text-muted-foreground">
            {' · '}
            {beside}
          </span>
        )}
      </span>
      {(newer === 'offered' || newer === 'refused') && (
        <Button type="button" variant="link" size="sm" className="touch-target h-auto p-0 text-xs pointer-coarse:h-auto pointer-coarse:min-w-0" onClick={showNewer} data-attr="model-newer-version-show">
          {t(newer === 'offered' ? 'stand.show' : 'stand.showAgain')}
        </Button>
      )}
    </ViewerSurface>
  )
}
