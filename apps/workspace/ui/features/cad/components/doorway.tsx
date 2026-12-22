'use client'

import { useEffect, useRef, type JSX, type ReactNode } from 'react'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import type { CadInstaller } from '@/lib/cad/wire'
import { useCadStation } from '../hooks/use-cad-station'
import { openOutside } from '../lib/host'
import { LinkStep } from './link-step'
import { BrowserPairing, HostPairing } from './pairing'
import { StationFailed, StationLoading, StationWaiting } from './station-states'

export interface CadDoorwayProps {
  onProject: (projectId: string) => void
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

function Step({ onProject, loadProjects }: CadDoorwayProps): JSX.Element {
  const { station, connection, host } = useCadStation()
  const projectId = station?.kind === 'linked' ? station.projectId : null
  const entered = useRef<string | null>(null)

  useEffect(() => {
    if (projectId === null || entered.current === projectId) return
    entered.current = projectId
    onProject(projectId)
  }, [projectId, onProject])

  if (!station)
    return connection.problem ? (
      <StationFailed problem={connection.problem} onRetry={connection.reload} />
    ) : (
      <StationLoading />
    )
  switch (station.kind) {
    case 'linked':
      return <StationLoading />
    case 'not-connected':
      return <Connect inside={host.inside} installers={connection.data?.installers ?? []} />
    case 'unlinked':
      return (
        <LinkStep
          key={station.model.projectKey}
          model={station.model}
          onLinked={connection.reload}
          onOpenOutside={openOutside}
          loadProjects={loadProjects}
        />
      )
    default:
      return <StationWaiting station={station} inside={host.inside} />
  }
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
