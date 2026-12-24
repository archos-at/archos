'use client'

import { createContext, useContext, useEffect, useMemo, useState, type JSX, type ReactNode } from 'react'
import type { CadModelView } from '@/lib/cad/wire'
import { rememberAskingComputer } from '@/shared/asked-on-computer'
import { useSignInWait } from '@/shared/hooks/use-sign-in-wait'
import { NO_OFFICE, type CadOffice } from '../lib/office'
import { noticeOf, troubleOf, type Notice } from '../lib/station'
import { rememberToldOfCopying, toldOfCopying } from '../lib/told-of-copying'
import { useCadStation } from './use-cad-station'

export interface OpenModel {
  projectId: string | null
  office: CadOffice
  inside: boolean
  stillLooking: boolean
  /** This project's model, while it is open and answers. */
  model: CadModelView | null
  highlighted: CadModelView | null
  notice: Notice | null
  reload: () => Promise<void>
  toldOfCopying: (modelId: string) => void
}

const OpenModelContext = createContext<OpenModel | null>(null)

/** Null where the office has no CAD connection. */
export const useOpenModel = (): OpenModel | null => useContext(OpenModelContext)

/** One look at the connection for everything on the page that speaks of the open model. */
export function OpenModelProvider({
  projectId,
  office = NO_OFFICE,
  children,
}: {
  projectId: string | null
  office?: CadOffice
  children: ReactNode
}): JSX.Element {
  const { station, connection, host } = useCadStation(office.name)
  const { data, reload } = connection
  const signInAskedByThePage = useSignInWait() !== 'none'
  const here =
    station.kind === 'linked' && station.projectId === projectId
      ? station.model
      : host.inside && station.kind !== 'several'
        ? null
        : (data?.models.find((one) => projectId !== null && one.linkedProjectId === projectId) ?? null)
  const [seen, setSeen] = useState<string | null>(null)
  const [told, setTold] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => setTold(toldOfCopying()), [])
  const isOpen = here !== null
  const inThisProgram = host.inside && (station.kind === 'linked' || station.kind === 'unlinked') ? station.model : null
  const thisComputer = inThisProgram?.deviceId ?? null
  const painted = host.inside ? inThisProgram : here
  useEffect(() => rememberAskingComputer(thisComputer), [thisComputer])
  useEffect(() => {
    if (isOpen) setSeen(projectId)
  }, [isOpen, projectId])

  const value = useMemo<OpenModel>(
    () => ({
      projectId,
      office,
      inside: host.inside,
      stillLooking: station.kind === 'loading' || station.kind === 'connecting',
      model: here && data && troubleOf(data, here) === null ? here : null,
      highlighted: painted?.highlighted ? painted : null,
      notice: noticeOf(station, data, {
        projectId,
        inside: host.inside,
        wasOpen: seen !== null && seen === projectId,
        toldOfCopying: told,
        signInAskedByThePage,
      }),
      reload,
      toldOfCopying: (modelId) => setTold(rememberToldOfCopying(modelId)),
    }),
    [projectId, office, host.inside, here, painted, data, station, seen, told, signInAskedByThePage, reload]
  )
  return <OpenModelContext.Provider value={value}>{children}</OpenModelContext.Provider>
}
