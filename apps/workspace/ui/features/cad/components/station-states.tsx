'use client'

import type { JSX, ReactNode } from 'react'
import { AlertTriangle, FileBox, MonitorOff } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadProblem } from '../lib/client'
import type { Station } from '../lib/station'

const Middle = ({ children }: { children: ReactNode }): JSX.Element => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 pb-16">{children}</div>
)

export function StationLoading(): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div
      role="status"
      aria-label={t('station.loading')}
      className="flex flex-col"
      data-testid="cad-station"
      data-state="loading"
    >
      <div className="flex min-h-14 flex-col justify-center gap-2 border-b px-4 py-2">
        <Skeleton className="h-4 w-44" />
        <Skeleton className="h-3 w-28" />
      </div>
      <div className="flex flex-col gap-3 px-4 py-4">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-9 w-full" />
      </div>
    </div>
  )
}

export function StationFailed({
  problem,
  onRetry,
}: {
  problem: CadProblem
  onRetry: () => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <div className="p-4" data-testid="cad-station" data-state="failed">
      <LoadError
        title={t('station.failedTitle')}
        description={t(`problems.${problem}`)}
        onRetry={onRetry}
      />
    </div>
  )
}

/** The model cannot be reached: said calmly, with the one thing that brings it back. */
export function StationWaiting({
  station,
  inside,
}: {
  station: Extract<Station, { kind: 'connecting' | 'away' | 'trouble' | 'no-model' }>
  inside: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const frame = {
    variant: 'bare',
    'data-testid': 'cad-station',
    'data-state': station.kind,
  } as const
  switch (station.kind) {
    case 'connecting':
      return (
        <Middle>
          <EmptyState
            {...frame}
            art={<Spinner size="lg" aria-hidden className="text-muted-foreground" />}
            title={t('station.connecting')}
            description={t('station.connectingHint')}
            role="status"
          />
        </Middle>
      )
    case 'no-model':
      return (
        <Middle>
          <EmptyState
            {...frame}
            icon={FileBox}
            title={t('station.noModelTitle')}
            description={t('station.noModelBody')}
          />
        </Middle>
      )
    case 'trouble':
      return (
        <Middle>
          <EmptyState
            {...frame}
            icon={AlertTriangle}
            tone="warning"
            title={t('station.troubleTitle')}
            description={t('station.troubleBody')}
          />
        </Middle>
      )
    case 'away': {
      const { device } = station
      const body = inside
        ? t('station.awayInside')
        : device?.name
          ? t('station.awayBody', { device: device.name })
          : t('station.awayAny')
      return (
        <Middle>
          <EmptyState
            {...frame}
            icon={MonitorOff}
            title={t('station.awayTitle')}
            description={body}
            action={
              device?.lastSeenAt ? (
                <p className="text-meta text-muted-foreground">
                  {t('station.lastSeen')} <TimeAgo date={device.lastSeenAt} locale={locale} />
                </p>
              ) : undefined
            }
          />
        </Middle>
      )
    }
  }
}
