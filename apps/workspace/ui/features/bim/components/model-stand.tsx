'use client'

import { useState, type JSX } from 'react'
import { formatShortDay, formatTimeOfDay, localCalendarDay } from '@/lib/format'
import type { FiledState } from '@/lib/bim/types'
import type { Translator } from '@/i18n'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'

function when({ at, by }: FiledState, t: Translator, locale: string): string {
  const day = localCalendarDay(new Date(at))
  const today = day === localCalendarDay()
  const words = today ? t('stand.today', { time: formatTimeOfDay(at, locale) }) : t('stand.earlier', { day: formatShortDay(day, locale) })
  return by ? `${words}, ${by}` : words
}

interface Drawn {
  modelId: string
  filed: FiledState
}

const NEWS = { reading: 'stand.arriving', failed: 'stand.unreadable' } as const

/** From when the drawn model is and by whom, and whether it is the current one; a newer one counts once it is drawn. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { locale, model: listed, modelId, drawnReadAt, t } = model
  const [held, setHeld] = useState<Drawn | null>(null)
  const before = held !== null && held.modelId === modelId ? held.filed : null
  const isDrawn = drawnReadAt === null || drawnReadAt === (listed?.extractedAt ?? null)
  const listedState = listed?.filed ?? null
  if (modelId !== null && listedState && isDrawn && before !== listedState) setHeld({ modelId, filed: listedState })
  const filed = isDrawn ? listedState : (before ?? listedState)
  if (!filed || modelId === null) return null
  const newer = listed?.newerVersion ?? (isDrawn ? null : 'reading')
  return (
    <ViewerSurface className="min-w-0 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={newer ? 'older' : 'current'}>
      <span className="block truncate" role="status">
        {when(filed, t, locale)}
        <span className="text-muted-foreground"> · {t(newer ? NEWS[newer] : 'stand.current')}</span>
      </span>
    </ViewerSurface>
  )
}
