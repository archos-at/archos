'use client'

import type { JSX } from 'react'
import { formatShortDay, formatTimeOfDay, localCalendarDay } from '@/lib/format'
import type { FiledState } from '@/lib/bim/types'
import type { Translator } from '@/i18n'
import { useNewerState } from '../hooks/use-newer-state'
import type { ModelViewController } from './use-model-view-controller'
import { ViewerSurface } from './viewer'

function when({ at, by }: FiledState, t: Translator, locale: string): string {
  const day = localCalendarDay(new Date(at))
  const today = day === localCalendarDay()
  const words = today ? t('stand.today', { time: formatTimeOfDay(at, locale) }) : t('stand.earlier', { day: formatShortDay(day, locale) })
  return by ? `${words}, ${by}` : words
}

/** From when the shown model is and by whom, and whether the project has a newer one. */
export function ModelStand({ model }: { model: ModelViewController }): JSX.Element | null {
  const { locale, lookup, model: shown, modelId, projectId, t } = model
  const newer = useNewerState(projectId, shown)
  const filed = shown?.filed ?? null
  if (!filed || modelId === null) return null
  return (
    <ViewerSurface className="flex min-w-0 items-center gap-2 px-2.5 py-1.5 text-xs" data-testid="model-stand" data-state={newer ? 'older' : 'current'}>
      <span className="min-w-0 truncate" role="status">
        {when(filed, t, locale)}
        <span className="text-muted-foreground">{newer ? (newer.ready ? '' : ` · ${t('stand.arriving')}`) : ` · ${t('stand.current')}`}</span>
      </span>
      {newer?.ready && (
        <button
          type="button"
          title={when(newer.filed, t, locale)}
          className="shrink-0 font-medium underline underline-offset-2"
          data-attr="model-show-newest-state"
          onClick={lookup.reload}
        >
          {t('stand.showNewest')}
        </button>
      )}
    </ViewerSurface>
  )
}
