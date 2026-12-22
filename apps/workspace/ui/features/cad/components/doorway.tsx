'use client'

import { useEffect, useRef, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import type { ProjectListItem } from '@/adapters/api/projects-client'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { useCadHost } from '../hooks/use-cad-host'
import { useCadStation, type CadStation } from '../hooks/use-cad-station'
import { openOutside } from '../lib/host'
import { NO_OFFICE, type CadOffice } from '../lib/office'
import { LinkStep } from './link-step'
import { ModelPicker } from './model-picker'
import { HostPairing } from './pairing'
import { SetupPage, SetupSwitchedOff } from './setup-page'
import { StationWaiting } from './station-states'

/** The bridge may arrive after the page; until then a page the program opened does not take itself for a browser's. */
export const BRIDGE_PATIENCE_MS = 5_000

export interface CadDoorwayProps {
  onProject: (projectId: string) => void
  office?: CadOffice
  /** The person came to give a linked model to another project. */
  relink?: boolean
  /** The person came for the installation file. */
  install?: boolean
  /** The address says the CAD program opened it. */
  fromProgram?: boolean
  loadProjects?: () => Promise<ProjectListItem[]>
}

/** Beside the model the shortest way into its project; in a browser the page that leads there. */
export function CadDoorway(props: CadDoorwayProps): JSX.Element {
  const { office = NO_OFFICE, relink = false, install = false, fromProgram = false } = props
  const cad = useCadStation(office.name)
  const place = usePlace(cad.host.looked, cad.host.inside, fromProgram)
  if (place === 'browser')
    return (
      <SetupPage
        cad={cad}
        office={office}
        relink={relink}
        install={install}
        onProject={props.onProject}
        loadProjects={props.loadProjects}
      />
    )
  return (
    <Window>
      {place === 'unknown' ? (
        <StationWaiting station={{ kind: 'loading', name: null }} />
      ) : (
        <Step {...props} cad={cad} office={office} relink={relink} />
      )}
    </Window>
  )
}

type Place = 'unknown' | 'program' | 'browser'

function usePlace(looked: boolean, inside: boolean, fromProgram: boolean): Place {
  const [waited, setWaited] = useState(!fromProgram)
  useEffect(() => {
    if (waited) return
    const timer = setTimeout(() => setWaited(true), BRIDGE_PATIENCE_MS)
    return () => clearTimeout(timer)
  }, [waited])
  if (inside) return 'program'
  return looked && waited ? 'browser' : 'unknown'
}

function Window({ children }: { children: JSX.Element }): JSX.Element {
  const t = useTranslations(cadCopy)
  return (
    <main className="bg-background flex h-dvh min-w-0 flex-col overflow-hidden" data-testid="cad-doorway">
      <h1 className="sr-only">{t('title')}</h1>
      {children}
    </main>
  )
}

function Step({
  cad: { station, connection, pick },
  onProject,
  office,
  relink,
  loadProjects,
}: CadDoorwayProps & { cad: CadStation; office: CadOffice; relink: boolean }): JSX.Element {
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
      return (
        <div
          className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-4 overflow-y-auto px-6 py-8"
          data-testid="cad-station"
          data-state="not-connected"
        >
          <HostPairing asksByItself />
        </div>
      )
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
  const { looked, inside } = useCadHost()
  if (looked && !inside) return <SetupSwitchedOff />
  return (
    <Window>
      <StationWaiting station={{ kind: inside ? 'switched-off' : 'loading', name: null }} />
    </Window>
  )
}
