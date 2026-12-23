'use client'

import type { JSX } from 'react'
import { Button } from '@/components/ui/button'
import { formatMoment } from '@/lib/format'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'
import { useSharedModel } from '../hooks/use-shared-model'

/** Only a version that came from an open model can be compared with it; a file put there by hand claims nothing. */
function standing(shared: CadSharedModelView | null): string | null {
  if (!shared?.newest || !shared.fileShowsNewest) return null
  if (shared.current === null) return 'stand.copied'
  return shared.current ? 'stand.sameAsOpen' : 'stand.changedSince'
}

/** Whether the drawn version is the newest there is, from when and by whom; a newer one waits here for a press. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { drawn, locale, model: listed, modelId, newer, showNewer, t } = model
  const { shared } = useSharedModel(model.projectId, listed?.documentId ?? null, listed?.extractedAt ?? null)
  const filed = drawn?.filed ?? null
  if (!filed || modelId === null) return null
  const coming = newer ?? listed?.newerVersion ?? (drawn?.extractedAt === listed?.extractedAt ? null : 'reading')
  const said = coming ? `stand.${coming}` : standing(shared)
  const time = [formatMoment(filed.at, locale), filed.by].filter(Boolean).join(', ')
  return (
    <ViewerSurface className="flex min-w-0 flex-wrap items-center gap-x-2 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={coming ? 'older' : 'current'}>
      <span className="min-w-0 text-pretty" role="status">
        {t(coming ? 'stand.older' : 'stand.current', { time })}
        {said && <span className="text-muted-foreground"> · {t(said)}</span>}
      </span>
      {(newer === 'offered' || newer === 'refused') && (
        <Button type="button" variant="link" size="sm" className="touch-target h-auto p-0 pointer-coarse:h-auto pointer-coarse:min-w-0" onClick={showNewer} data-attr="model-newer-version-show">
          {t(newer === 'offered' ? 'stand.show' : 'stand.showAgain')}
        </Button>
      )}
    </ViewerSurface>
  )
}
