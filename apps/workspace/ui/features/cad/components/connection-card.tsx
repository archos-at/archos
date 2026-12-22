'use client'

import { useState, type JSX } from 'react'
import { AlertTriangle, ChevronRight, Laptop, MonitorOff } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { LoadError } from '@/components/ui/load-error'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadDeviceView, CadInstaller, CadModelView } from '@/lib/cad/wire'
import { formatCalendarDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import { useCadHost } from '../hooks/use-cad-host'
import { useCadConnection } from '../hooks/use-cad-station'
import { problemOf, type CadProblem } from '../lib/client'
import { INSTALLATION_HASH } from '../lib/office'
import { BrowserPairing, HostPairing } from './pairing'

/** The machines whose CAD program may answer for this person: connect one, cut one off. */
export function CadConnectionCard(): JSX.Element {
  const t = useTranslations(cadCopy)
  const client = useCadClient()
  const host = useCadHost()
  const { data, problem, reload } = useCadConnection()
  const [leaving, setLeaving] = useState<CadDeviceView | null>(null)
  const [refusal, setRefusal] = useState<CadProblem | null>(null)
  const devices = data?.devices ?? []
  const installers = data?.installers ?? []
  const linked = (data?.models ?? []).filter((model) => model.linkedProjectId !== null)
  const offersHost = host.inside && host.status?.state === 'not-connected'

  const disconnect = async (): Promise<void> => {
    if (!leaving) return
    setRefusal(null)
    try {
      await client.removeDevice(leaving.id)
      await reload()
    } catch (error) {
      setRefusal(problemOf(error))
    }
    setLeaving(null)
  }

  const unlink = async (model: CadModelView): Promise<void> => {
    if (!model.linkedProjectId) return
    setRefusal(null)
    try {
      await client.unlink(model.linkedProjectId, model.projectKey)
      await reload()
    } catch (error) {
      setRefusal(problemOf(error))
    }
  }

  return (
    <Card id="cad-connection" data-testid="cad-connection" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {t('connect.title')}
        </CardTitle>
        <CardDescription>{t('connect.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {(devices.length > 0 || installers.length === 0 || refusal !== null) && (
        <section className="flex flex-col gap-2">
          <SectionLabel as="h3">{t('connect.devices')}</SectionLabel>
          {refusal && (
            <p role="alert" className="text-destructive text-sm">
              {t(`problems.${refusal}`)}
            </p>
          )}
          {data === null && problem ? (
            <LoadError
              title={t('station.failedTitle')}
              description={t(`problems.${problem}`)}
              onRetry={reload}
            />
          ) : data === null ? (
            <Skeleton className="h-14 w-full" />
          ) : devices.length === 0 ? (
            <p className="text-muted-foreground text-sm">{t('connect.noDevices')}</p>
          ) : (
            <ul className="flex flex-col">
              {devices.map((device) => (
                <DeviceRow
                  key={device.id}
                  device={device}
                  onDisconnect={() => setLeaving(device)}
                />
              ))}
            </ul>
          )}
        </section>
        )}
        {linked.length > 0 && (
          <section className="flex flex-col gap-2">
            <SectionLabel as="h3">{t('connect.models')}</SectionLabel>
            <ul className="flex flex-col">
              {linked.map((model) => (
                <ModelRow
                  key={model.projectKey}
                  model={model}
                  onUnlink={() => void unlink(model)}
                />
              ))}
            </ul>
          </section>
        )}
        {(data !== null || offersHost) && (
        <section className="flex flex-col gap-3">
          {offersHost ? (
            <HostPairing />
          ) : (
            <HowToConnect first={devices.length === 0} installers={installers} />
          )}
        </section>
        )}
      </CardContent>
      <ConfirmDialog
        open={leaving !== null}
        onOpenChange={(open) => !open && setLeaving(null)}
        title={t('connect.disconnectTitle', { device: leaving?.name ?? t('connect.device') })}
        description={t('connect.disconnectBody')}
        confirmLabel={t('connect.disconnect')}
        cancelLabel={t('connect.cancel')}
        onConfirm={disconnect}
        confirmTestId="cad-machine-disconnect-confirm"
      />
    </Card>
  )
}

/** The way in is open for a person's first machine, and one press away for every further one. */
function HowToConnect({
  first,
  installers,
}: {
  first: boolean
  installers: CadInstaller[]
}): JSX.Element {
  const t = useTranslations(cadCopy)
  if (first)
    return (
      <>
        <SectionLabel as="h3">{t('connect.outsideTitle')}</SectionLabel>
        <BrowserPairing installers={installers} />
      </>
    )
  return (
    <Collapsible defaultOpen={window.location.hash === INSTALLATION_HASH} className="group/connect flex flex-col">
      <CollapsibleTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 self-start px-2"
          data-attr="cad-machine-add-toggle"
        >
          <ChevronRight
            className="text-muted-foreground duration-quick transition-transform ease-out group-data-[state=open]/connect:rotate-90 motion-reduce:transition-none"
            aria-hidden
          />
          {t('connect.another')}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-3">
        <BrowserPairing installers={installers} />
      </CollapsibleContent>
    </Collapsible>
  )
}

function ModelRow({ model, onUnlink }: { model: CadModelView; onUnlink: () => void }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <li className={cn(ROW_HAIRLINE, 'flex min-h-14 items-center gap-3 py-2')}>
      <div className="min-w-0 flex-1">
        <p className="text-name truncate">{model.projectName || t('connect.untitled')}</p>
        <p className="text-meta text-muted-foreground truncate">{model.linkedProjectName}</p>
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onUnlink}
        data-attr="cad-model-unlink"
      >
        {t('connect.unlink')}
      </Button>
    </li>
  )
}

function DeviceRow({
  device,
  onDisconnect,
}: {
  device: CadDeviceView
  onDisconnect: () => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const state = !device.live ? 'away' : device.problems.length > 0 ? 'trouble' : 'live'
  return (
    <li className={cn(ROW_HAIRLINE, 'flex min-h-14 items-center gap-3 py-2')} data-state={state}>
      <div className="min-w-0 flex-1">
        <p className="text-name truncate">{device.name ?? t('connect.device')}</p>
        <p className="text-meta text-muted-foreground flex flex-wrap items-center gap-x-1.5">
          {state === 'live' && (
            <span className="text-success flex items-center gap-1.5 font-medium">
              <span className="size-1.5 rounded-full bg-current" aria-hidden />
              {t('connect.stateLive')}
            </span>
          )}
          {state === 'trouble' && (
            <span className="text-foreground flex items-center gap-1 font-medium">
              <AlertTriangle className="text-warning size-3.5" aria-hidden />
              {t('connect.stateTrouble')}
            </span>
          )}
          {state === 'away' && (
            <span className="flex items-center gap-1.5">
              <MonitorOff className="size-3.5" aria-hidden />
              {t('connect.stateAway')}
            </span>
          )}
        </p>
        <p className="text-meta text-muted-foreground">
          {state === 'away' && device.lastSeenAt ? (
            <>
              {t('station.lastSeen')} <TimeAgo date={device.lastSeenAt} locale={locale} />
            </>
          ) : (
            t('connect.connectedSince', { date: formatCalendarDate(device.connectedAt, locale) })
          )}
        </p>
      </div>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={onDisconnect}
        data-attr="cad-machine-disconnect"
      >
        {t('connect.disconnect')}
      </Button>
    </li>
  )
}
