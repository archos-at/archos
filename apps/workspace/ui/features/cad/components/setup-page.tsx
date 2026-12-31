'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { ArrowRight, Check } from 'lucide-react'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { Logo } from '@/components/brand/logo'
import { BackLink } from '@/components/shell/back-link'
import { CAD_PLACES, type CadPlace } from '@/components/shell/cad-places'
import { FIRST_PLACE } from '@/components/shell/landing'
import { Button } from '@/components/ui/button'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { cn } from '@/lib/utils'
import type { CadStation } from '../hooks/use-cad-station'
import { useThisComputer } from '../hooks/use-this-computer'
import { openOutside } from '../lib/host'
import type { CadOffice } from '../lib/office'
import { isWaiting, type Station } from '../lib/station'
import { InstallerOffer } from './installer-offer'
import { LinkStep } from './link-step'
import { ModelPicker } from './model-picker'
import { MoreInPlace } from './more-in-place'
import { OneTimeCode } from './pairing'
import { PlaceLink, usePlaceName } from './place-link'
import { SetupPicture } from './setup-picture'
import { StationAction } from './station-action'
import { useStationSentence } from './station-states'
import { MODEL_CONTENT } from '@/lib/analytics/posthog-config'

export interface SetupPageProps {
  cad: CadStation
  office: CadOffice
  relink: boolean
  install: boolean
  onProject: (projectId: string) => void
  loadProjects?: () => Promise<ProjectListItem[]>
}

const needsFile = ({ kind }: Station): boolean => kind === 'not-connected' || kind === 'missing' || kind === 'outdated'

/** In a browser: what it is, the file for this computer, and the way on as soon as the program answers. */
export function SetupPage({ cad, office, relink, install, onProject, loadProjects }: SetupPageProps): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  const { station, connection, pick } = cad
  const computer = useThisComputer()
  const [chosen, setChosen] = useState(false)
  const chosenProject = chosen && !relink && station.kind === 'linked' ? station.projectId : null
  useEffect(() => {
    if (chosenProject !== null) onProject(chosenProject)
  }, [chosenProject, onProject])

  const known = connection.data
  const installers = known?.installers ?? []
  const getsFile = known !== null && (install || needsFile(station))
  const asks = !getsFile && (station.kind === 'several' || station.kind === 'unlinked' || (relink && station.kind === 'linked'))
  return (
    <SetupFrame>
      {!asks && (
        <div className="flex flex-col gap-2">
          <h1 className={cn('text-balance', PAGE_TITLE_CLASS)}>{nameOf('doorway')}</h1>
          <p className="text-muted-foreground text-pretty">{t('setup.lead')}</p>
          {known?.sharesModels && (
            <div className="text-muted-foreground flex flex-col gap-1 text-sm text-pretty" data-testid="cad-setup-copies">
              <p>{t('setup.copiesShort')}</p>
              <MoreInPlace label={t('setup.copiesMore')} data-attr="cad-setup-copies-more">
                <p>{t('setup.copies')}</p>
                <p>
                  {t('setup.copiesOff', { switch: t('sharing.switch') })}{' '}
                  <PlaceLink place="ownComputers" data-attr="cad-setup-copies-where" />.
                </p>
                <p>
                  {t('setup.copiesOffice')}{' '}
                  <PlaceLink place="officeCopies" data-attr="cad-setup-copies-office" />.
                </p>
              </MoreInPlace>
            </div>
          )}
          <p className="text-muted-foreground text-sm text-pretty" data-testid="cad-setup-providers">
            {t('setup.providers')}{' '}
            <Inline href="/legal/subprocessors" data-attr="cad-setup-providers">
              {t('setup.providersList')}
            </Inline>
          </p>
          {office.managesOffice && installers.length > 0 && (
            <p className="text-muted-foreground text-sm text-pretty" data-testid="cad-setup-office">
              {t('setup.forOffice')}{' '}
              <PlaceLink place="officeRollout" data-attr="cad-rollout-open" />
            </p>
          )}
        </div>
      )}
      {asks && <h1 className="sr-only">{nameOf('doorway')}</h1>}
      <div data-testid="cad-setup" data-state={getsFile ? 'file' : station.kind} className="flex min-w-0 flex-col gap-5">
        {getsFile && (
          <div className="arrives">
            <InstallerOffer installers={installers} />
          </div>
        )}
        {asks && station.kind === 'several' ? (
          <ModelPicker
            models={station.models}
            className="mx-0 max-w-none flex-none overflow-visible px-0 py-0"
            onPick={(instanceId) => {
              setChosen(true)
              pick(instanceId)
            }}
          />
        ) : asks && (station.kind === 'unlinked' || station.kind === 'linked') ? (
          <LinkStep
            key={station.model.projectKey}
            model={station.model}
            office={office}
            onLinked={onProject}
            onOpenOutside={openOutside}
            loadProjects={loadProjects}
            className="flex-none overflow-visible px-0 py-0 sm:max-w-none"
          />
        ) : (
          <Live station={station} office={office} getsFile={getsFile} waits={computer === 'other' || installers.some(({ system }) => system === computer)} onProject={onProject} />
        )}
      </div>
      {known !== null && (
        <div className="arrives flex min-w-0 flex-col gap-1">
          {!getsFile && installers.length > 0 && (
            <MoreInPlace label={t('setup.again')} data-attr="cad-setup-again">
              <InstallerOffer installers={installers} />
            </MoreInPlace>
          )}
          {!asks && (
            <MoreInPlace label={t('connect.codeNeeded')} data-attr="cad-code-toggle">
              <OneTimeCode />
            </MoreInPlace>
          )}
          {known.devices.length > 0 && <Onward place={office.managesOffice ? 'officeComputers' : 'ownComputers'} data-attr="cad-devices-open" />}
        </div>
      )}
    </SetupFrame>
  )
}

const Inline = ({ href, 'data-attr': dataAttr, children }: { href: string; 'data-attr': string; children: ReactNode }): JSX.Element => (
  <Link href={href} className="text-foreground underline underline-offset-4" data-attr={dataAttr}>
    {children}
  </Link>
)

function Onward({ place, 'data-attr': dataAttr }: { place: CadPlace; 'data-attr': string }): JSX.Element {
  const nameOf = usePlaceName()
  return (
    <Button asChild variant="ghost" size="sm" className="text-muted-foreground -ml-2 self-start px-2" data-attr={dataAttr}>
      <Link href={CAD_PLACES[place].path} data-attr={dataAttr}>
        <ArrowRight aria-hidden />
        {nameOf(place)}
      </Link>
    </Button>
  )
}

function Live({
  station,
  office,
  getsFile,
  waits,
  onProject,
}: {
  station: Station
  office: CadOffice
  getsFile: boolean
  /** Something can still connect: there is a file for this computer, or the person installs elsewhere. */
  waits: boolean
  onProject: (projectId: string) => void
}): JSX.Element | null {
  const t = useTranslations(cadCopy)
  const say = useStationSentence()
  if (station.kind === 'linked')
    return (
      <div key="linked" className="arrives flex flex-col items-start gap-4">
        <div role="status" className="flex flex-col gap-1">
          <p className="text-success flex items-center gap-2 font-medium">
            <Check className="size-4" aria-hidden />
            {t('setup.connected')}
          </p>
          <p className="text-sm text-pretty [overflow-wrap:anywhere]">
            {t('setup.belongs', {
              model: station.model.projectName || t('connect.untitled'),
              project: station.model.linkedProjectName ?? '',
            })}
          </p>
        </div>
        <Button
          type="button"
          size="lg"
          variant={getsFile ? 'secondary' : 'default'}
          onClick={() => onProject(station.projectId)}
          data-attr="cad-setup-project"
        >
          {t('setup.toProject')}
          <ArrowRight aria-hidden />
        </Button>
      </div>
    )
  if (getsFile)
    return waits ? (
      <p role="status" className="text-muted-foreground flex items-center gap-2 text-sm">
        <span className="bg-muted-foreground size-1.5 shrink-0 animate-caret-breathe rounded-full motion-reduce:animate-none" aria-hidden />
        {t('setup.watching')}
      </p>
    ) : null
  if (station.kind === 'loading') return <Skeleton className="h-10 w-52 max-w-full" data-testid="cad-setup-loading" />
  if (!isWaiting(station)) return null
  const isSetUp = station.kind === 'no-model' || station.kind === 'away'
  return (
    <div key={station.kind} className="arrives flex flex-col items-start gap-4">
      <div role="status" className="flex flex-col gap-1">
        {isSetUp && (
          <p className="flex items-center gap-2 font-medium">
            <Check className="text-success size-4" aria-hidden />
            {t('setup.ready')}
          </p>
        )}
        <p className="text-sm text-pretty">{say(station)}</p>
      </div>
      <StationAction station={station} office={office} leave={false} />
    </div>
  )
}

export function SetupSwitchedOff(): JSX.Element {
  const t = useTranslations(cadCopy)
  const nameOf = usePlaceName()
  return (
    <SetupFrame>
      <div className="flex flex-col gap-2">
        <h1 className={cn('text-balance', PAGE_TITLE_CLASS)}>{nameOf('doorway')}</h1>
        <p className="text-muted-foreground text-pretty" data-testid="cad-setup" data-state="switched-off">
          {t('station.states.switched-off')}
        </p>
      </div>
      <Button asChild variant="secondary" className="self-start" data-attr="cad-setup-leave">
        <Link href={FIRST_PLACE}>{t('setup.back')}</Link>
      </Button>
    </SetupFrame>
  )
}

const SetupFrame = ({ children }: { children: ReactNode }): JSX.Element => {
  const t = useTranslations(cadCopy)
  return (
    <main className="bg-background h-dvh min-w-0 overflow-y-auto" data-testid="cad-setup-page" {...MODEL_CONTENT}>
      <div className="mx-auto flex min-h-full w-full max-w-6xl flex-col px-5 py-5 sm:px-8">
        <div className="flex items-center justify-between gap-4">
          <Link href={FIRST_PLACE} aria-label={t('setup.back')} className="text-foreground rounded-control">
            <Logo size="small" />
          </Link>
          <BackLink fallbackHref={FIRST_PLACE} fallbackLabel={t('setup.back')} className="text-sm" />
        </div>
        <div className="grid flex-1 content-start items-start gap-8 py-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-14 lg:pt-[max(1.5rem,calc(50dvh-20rem))]">
          <div className="lg:sticky lg:top-6">
            <SetupPicture />
          </div>
          <div className="flex min-w-0 flex-col gap-6">{children}</div>
        </div>
      </div>
    </main>
  )
}
