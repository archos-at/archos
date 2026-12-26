'use client'

import type { JSX } from 'react'
import { EmptyState } from '@/components/ui/empty-state'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import { NO_OFFICE, type CadOffice } from '../lib/office'
import type { Waiting } from '../lib/station'
import { StationAction } from './station-action'
import { StationPicture } from './station-picture'

/** What the person reads about a state: one sentence, naming the office or computer where one is known. */
export function useStationSentence(): (station: Waiting) => string {
  const t = useTranslations(cadCopy)
  return ({ kind, name }) =>
    (kind === 'other-office' || kind === 'away') && name
      ? t(`station.named.${kind}`, { name })
      : t(`station.states.${kind}`)
}

/** The model cannot be reached: a picture, one sentence and the press that helps. */
export function StationWaiting({
  station,
  office = NO_OFFICE,
}: {
  station: Waiting
  office?: CadOffice
}): JSX.Element {
  const say = useStationSentence()
  const passing = station.kind === 'loading' || station.kind === 'connecting'
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 pb-16">
      <EmptyState
        variant="bare"
        data-testid="cad-station"
        data-state={station.kind}
        role="status"
        className={cn(
          'max-w-sm',
          passing &&
            'animate-in fade-in-0 fill-mode-backwards duration-base delay-300 motion-reduce:animate-none'
        )}
        art={<StationPicture kind={station.kind} />}
        title={say(station)}
        action={<StationAction station={station} office={office} />}
      />
    </div>
  )
}
