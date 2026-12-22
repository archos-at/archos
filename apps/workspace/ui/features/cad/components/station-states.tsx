'use client'

import type { JSX, ReactNode } from 'react'
import { AlertTriangle, FileBox, MonitorOff } from 'lucide-react'
import { EmptyState } from '@/components/ui/empty-state'
import { LoadError } from '@/components/ui/load-error'
import { Spinner } from '@/components/ui/spinner'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadProblem } from '../lib/client'
import type { Station } from '../lib/station'

const Middle = ({ children }: { children: ReactNode }): JSX.Element => (
  <div className="flex flex-1 flex-col items-center justify-center px-6 pb-16">{children}</div>
)

/** Most openings pass through here in a moment, so nothing is drawn that the project would then replace. */
export function StationLoading(): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <Middle>
      <EmptyState
        variant="bare"
        data-testid="cad-station"
        data-state="loading"
        className="animate-in fade-in-0 fill-mode-backwards duration-base delay-300 motion-reduce:animate-none"
        art={<Spinner size="lg" aria-hidden className="text-muted-foreground" />}
        title={t('station.loading')}
        role="status"
      />
    </Middle>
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
    <div className="m-auto w-full max-w-md p-4" data-testid="cad-station" data-state="failed">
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
