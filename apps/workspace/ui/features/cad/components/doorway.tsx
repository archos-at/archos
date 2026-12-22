'use client'

import { useEffect, useRef, type JSX, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller } from '@/lib/cad/wire'
import { useCadStation } from '../hooks/use-cad-station'
import { openOutside } from '../lib/host'
import { NO_OFFICE, type CadOffice } from '../lib/office'
import { LinkStep } from './link-step'
import { ModelPicker } from './model-picker'
import { BrowserPairing, HostPairing } from './pairing'
import { StationWaiting } from './station-states'

export interface CadDoorwayProps {
  onProject: (projectId: string) => void
  office?: CadOffice
  /** The person came to give a linked model to another project. */
  relink?: boolean
  loadProjects?: () => Promise<ProjectListItem[]>
}

/** Connect once, name the project once; from then on the window simply shows that project. */
export function CadDoorway(props: CadDoorwayProps): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <main
      className="bg-background flex h-dvh min-w-0 flex-col overflow-hidden"
      data-testid="cad-doorway"
    >
      <h1 className="sr-only">{t('title')}</h1>
      <Step {...props} />
    </main>
  )
}

function Step({
  onProject,
  office = NO_OFFICE,
  relink = false,
  loadProjects,
}: CadDoorwayProps): JSX.Element {
  const { station, connection, host, pick } = useCadStation(office.name)
  const projectId = station.kind === 'linked' && !relink ? station.projectId : null
  const entered = useRef<string | null>(null)

  useEffect(() => {
    if (projectId === null || entered.current === projectId) return
    entered.current = projectId
    onProject(projectId)
  }, [projectId, onProject])

  switch (station.kind) {
    case 'linked':
      if (!relink) return <StationWaiting station={{ kind: 'loading', name: null }} />
      return (
        <LinkStep
          key={station.model.projectKey}
          model={station.model}
          canCreate={office.canCreateProjects}
          onLinked={(id) => onProject(id)}
          onOpenOutside={openOutside}
          loadProjects={loadProjects}
        />
      )
    case 'not-connected':
      return <Connect inside={host.inside} installers={connection.data?.installers ?? []} />
    case 'several':
      return <ModelPicker models={station.models} onPick={pick} />
    case 'unlinked':
      return (
        <LinkStep
          key={station.model.projectKey}
          model={station.model}
          canCreate={office.canCreateProjects}
          onLinked={connection.reload}
          onOpenOutside={openOutside}
          loadProjects={loadProjects}
        />
      )
    default:
      return <StationWaiting station={station} office={office} />
  }
}

const FEATURE_POLL_MS = 60_000

/** For an office the program is not switched on for: said plainly, and gone by itself once it is. */
export function CadSwitchedOff(): JSX.Element {
  const { refresh } = useRouter()
  useEffect(() => {
    const timer = setInterval(refresh, FEATURE_POLL_MS)
    return () => clearInterval(timer)
  }, [refresh])
  return (
    <main className="bg-background flex h-dvh min-w-0 flex-col overflow-hidden">
      <StationWaiting station={{ kind: 'switched-off', name: null }} />
    </main>
  )
}

function Connect({ inside, installers }: { inside: boolean; installers: CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  if (inside)
    return (
      <Frame>
        <HostPairing asksByItself />
      </Frame>
    )
  return (
    <Frame>
      <h2 className="text-section">{t('connect.outsideTitle')}</h2>
      <BrowserPairing installers={installers} />
    </Frame>
  )
}

const Frame = ({ children }: { children: ReactNode }): JSX.Element => (
  <div
    className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 overflow-y-auto px-6 py-8"
    data-testid="cad-station"
    data-state="not-connected"
  >
    {children}
  </div>
)
