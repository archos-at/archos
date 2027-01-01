'use client'

import { useState, type JSX, type Ref } from 'react'
import Link from 'next/link'
import { AlertTriangle, Laptop, MonitorOff } from 'lucide-react'
import { CAD_PLACES } from '@/components/shell/cad-places'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { LoadError } from '@/components/ui/load-error'
import { ROW_HAIRLINE } from '@/components/ui/row-hairline'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { TimeAgo } from '@/components/ui/time-ago'
import { useArrival } from '@/hooks/use-arrival'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadDeviceView, CadModelView } from '@/lib/cad/wire'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useCadClient } from '../hooks/client-context'
import { useComputerSaid } from '../hooks/use-computer-said'
import { useCadHost } from '../hooks/use-cad-host'
import { useCadConnection } from '../hooks/use-cad-station'
import { isDesk, useThisComputer } from '../hooks/use-this-computer'
import { problemOf, type CadProblem } from '../lib/client'
import { DOORWAY_PATH, INSTALLATION_PATH, OWN_COPYING_ANCHOR, OWN_INSTALLATION_ANCHOR } from '../lib/office'
import { EndConnectionDialog, type Leaving } from './end-connection'
import { LinkInSentence } from './link-in-sentence'
import { LinkedModelRow } from './linked-model-row'
import { HostPairing } from './pairing'
import { PlaceLink, usePlaceName } from './place-link'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'

/** The machines whose CAD program may answer for this person: connect one, cut one off. */
export function CadConnectionCard({ managesOffice = false }: { managesOffice?: boolean }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const client = useCadClient()
  const host = useCadHost()
  const { data, problem, reload } = useCadConnection()
  const said = useComputerSaid()
  const thisComputer = useThisComputer()
  const [leaving, setLeaving] = useState<Leaving | null>(null)
  const [refusal, setRefusal] = useState<CadProblem | null>(null)
  const copyingArrival = useArrival<HTMLElement>(OWN_COPYING_ANCHOR)
  const devices = data?.devices ?? []
  const linked = (data?.models ?? []).filter((model) => model.linkedProjectId !== null)
  const offersHost = host.inside && host.status?.state === 'not-connected'
  const installedOn = new Set([...devices.map((device) => device.platform), ...(host.inside && isDesk(thisComputer) ? [thisComputer] : [])])

  const disconnect = async (deviceId: string): Promise<void> => {
    await client.removeDevice(deviceId)
    await reload()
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
    <Card ref={useArrival('cad-connection')} id="cad-connection" data-testid="cad-connection" className="scroll-mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Laptop className="text-muted-foreground size-4" aria-hidden />
          {nameOf('ownComputers')}
        </CardTitle>
        <CardDescription>
          <span key={devices.length === 0 ? 'none' : 'some'} className={cn(data !== null && 'arrives')}>
            {devices.length === 0 ? t('connect.description') : t('connect.onlyYours')}
          </span>
          {managesOffice && (
            <>
              {' '}
              <PlaceLink place="officeComputers" data-attr="cad-office-computers-open" />
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <Arrival>
          {(devices.length > 0 || (data === null && problem) || refusal !== null) && (
          <section className="flex flex-col gap-2">
            <SectionLabel as="h3">{t('connect.devices')}</SectionLabel>
            <Arrival>
              {refusal && (
                <p role="alert" className="text-destructive text-sm">
                  {t(`problems.${refusal}`)}
                </p>
              )}
            </Arrival>
            {data === null && problem ? (
              <LoadError
                title={t('station.failedTitle')}
                description={t(`problems.${problem}`)}
                onRetry={reload}
              />
            ) : (
              <ul className="arrives flex flex-col">
                <PresentRows>
                  {devices.map((device) => (
                    <DeviceRow
                      key={device.id}
                      device={device}
                      onDisconnect={() => setLeaving({ id: device.id, computer: said(device).title, person: null })}
                    />
                  ))}
                </PresentRows>
              </ul>
            )}
          </section>
          )}
        </Arrival>
        <Arrival>
          {linked.length > 0 && (
            <section ref={copyingArrival} id={OWN_COPYING_ANCHOR} className="arrives flex scroll-mt-6 flex-col gap-2">
              <SectionLabel as="h3">{nameOf('ownCopying')}</SectionLabel>
              <ul className="flex flex-col">
                <PresentRows>
                  {linked.map((model) => (
                    <LinkedModelRow
                      key={model.projectKey}
                      model={model}
                      sharesModels={data?.sharesModels ?? false}
                      onChanged={reload}
                      onUnlink={() => unlink(model)}
                    />
                  ))}
                </PresentRows>
              </ul>
            </section>
          )}
        </Arrival>
        {data === null && !problem && !offersHost && <Skeleton className="rounded-control h-9 w-44 self-start pointer-coarse:h-11" />}
        {(offersHost || (data !== null && !(host.inside && devices.length > 0))) && (
        <section className="arrives flex flex-col gap-3">
          {offersHost ? (
            <HostPairing />
          ) : (
            <Button
              asChild
              variant={devices.length === 0 ? 'default' : 'secondary'}
              className="self-start"
              data-attr="cad-setup-open"
            >
              <Link href={devices.length === 0 ? DOORWAY_PATH : INSTALLATION_PATH}>
                {t(devices.length === 0 ? 'setup.setUp' : 'connect.another')}
              </Link>
            </Button>
          )}
        </section>
        )}
        <Arrival>
          {(devices.length > 0 || host.inside) && (
            <OnThisComputer systems={installedOn} versions={devices.flatMap((device) => (device.version ? [{ computer: said(device).title, version: device.version }] : []))} />
          )}
        </Arrival>
      </CardContent>
      <EndConnectionDialog leaving={leaving} onClose={() => setLeaving(null)} onEnd={disconnect} />
    </Card>
  )
}

/** What a person asks once it is installed: what happens to the model, what was installed, and how it goes away again. */
function OnThisComputer({ systems, versions }: { systems: ReadonlySet<string | null>; versions: readonly { computer: string; version: string }[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const distinct = new Set(versions.map(({ version }) => version))
  const versionText = distinct.size === 1 ? [...distinct][0] : versions.map((each) => t('connect.about.version.on', each)).join(', ')
  const facts = [
    { key: 'model', text: t('connect.about.model.text') },
    { key: 'installed', text: t('connect.about.installed.text') },
    ...(versionText ? [{ key: 'version', text: versionText } as const] : []),
    { key: 'updates', text: <LinkInSentence say={(place) => t('connect.about.updates.text', { place })} href={CAD_PLACES.officeUpdates.path} label={nameOf('officeUpdates')} data-attr="cad-about-office-updates" /> },
    { key: 'removal', text: [systems.has('windows') && t('connect.about.removal.windows'), systems.has('macos') && t('connect.about.removal.macos'), t('connect.about.removal.text')].filter(Boolean).join(' ') },
  ] as const
  return (
    <section
      ref={useArrival<HTMLElement>(OWN_INSTALLATION_ANCHOR)}
      id={OWN_INSTALLATION_ANCHOR}
      className="arrives flex scroll-mt-6 flex-col gap-2"
      data-testid="cad-about"
    >
      <SectionLabel as="h3">{nameOf('ownInstallation')}</SectionLabel>
      <dl className="flex flex-col gap-3 text-sm">
        {facts.map(({ key, text }) => (
          <div key={key} className="flex flex-col gap-0.5 sm:flex-row sm:gap-6">
            <dt className="font-medium sm:w-24 sm:shrink-0">{t(`connect.about.${key}.label`)}</dt>
            <dd className="text-muted-foreground text-pretty">{text}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

function DeviceRow({
  ref,
  device,
  onDisconnect,
}: {
  ref?: Ref<HTMLLIElement>
  device: CadDeviceView
  onDisconnect: () => void
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { title, beside } = useComputerSaid()(device)
  const state = !device.live ? 'away' : device.problems.length > 0 ? 'trouble' : 'live'
  return (
    <li ref={ref} className={cn(ROW_HAIRLINE, 'flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 py-2')} data-state={state}>
      <div className="min-w-48 flex-1">
        <p className="text-name [overflow-wrap:anywhere]">{title}</p>
        {beside && <p className="text-meta text-muted-foreground [overflow-wrap:anywhere]">{beside}</p>}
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
            t('connect.connectedSince', { date: formatDate(device.connectedAt, locale) })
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
        {t('ending.action')}
      </Button>
    </li>
  )
}
