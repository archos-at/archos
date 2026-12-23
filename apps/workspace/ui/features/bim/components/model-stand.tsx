'use client'

import { useState, type JSX } from 'react'
import { formatShortDay, formatTimeOfDay, localCalendarDay } from '@/lib/format'
import type { FiledState } from '@/lib/bim/types'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { Translator } from '@/i18n'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'
import { useSharedModel } from '../hooks/use-shared-model'

function when({ at, by }: FiledState, t: Translator, locale: string): string {
  const day = localCalendarDay(new Date(at))
  const today = day === localCalendarDay()
  const words = today ? t('stand.today', { time: formatTimeOfDay(at, locale) }) : t('stand.earlier', { day: formatShortDay(day, locale), time: formatTimeOfDay(at, locale) })
  return by ? `${words}, ${by}` : words
}

interface Drawn {
  modelId: string
  filed: FiledState
}

const NEWS = { reading: 'stand.arriving', failed: 'stand.unreadable' } as const

/** Only the copy of a model somebody works on can be up to date; a file put there by hand claims nothing. */
function standing(shared: CadSharedModelView | null): string | null {
  if (!shared?.newest || !shared.fileShowsNewest) return null
  if (shared.current === null) return 'stand.newestCopy'
  return shared.current ? 'stand.sameAsOpen' : 'stand.changedSince'
}

/** From when the drawn model is and by whom, and how it stands to what is open; a newer one counts once it is drawn. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { locale, model: listed, modelId, drawnReadAt, t } = model
  const [held, setHeld] = useState<Drawn | null>(null)
  const { shared } = useSharedModel(model.projectId, listed?.documentId ?? null, listed?.extractedAt ?? null)
  const before = held !== null && held.modelId === modelId ? held.filed : null
  const isDrawn = drawnReadAt === null || drawnReadAt === (listed?.extractedAt ?? null)
  const listedState = listed?.filed ?? null
  if (modelId !== null && listedState && isDrawn && before !== listedState) setHeld({ modelId, filed: listedState })
  const filed = isDrawn ? listedState : (before ?? listedState)
  if (!filed || modelId === null) return null
  const newer = listed?.newerVersion ?? (isDrawn ? null : 'reading')
  const said = newer ? NEWS[newer] : standing(shared)
  return (
    <ViewerSurface className="min-w-0 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={newer ? 'older' : 'current'}>
      <span className="block truncate" role="status">
        {when(filed, t, locale)}
        {said && <span className="text-muted-foreground"> · {t(said)}</span>}
      </span>
    </ViewerSurface>
  )
}
