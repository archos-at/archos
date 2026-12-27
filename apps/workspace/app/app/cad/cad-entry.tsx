'use client'

import { useCallback, useEffect, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { CadDoorway, CadSwitchedOff, type CadOffice } from '@/features/cad'
import { useLocale, type Locale } from '@/i18n'
import { PROGRAM_TASK_PARAMETER, type ProgramTask } from '@/lib/cad/program-page'

/** `spoken` is the CAD program's own language, for a person who has not chosen one yet; no `office` where the program is not switched on. */
export function CadEntry({
  spoken,
  office,
  relink = false,
  install = false,
  task = null,
  fromProgram = false,
}: {
  spoken: Locale | null
  office: CadOffice | null
  relink?: boolean
  install?: boolean
  task?: ProgramTask | null
  fromProgram?: boolean
}): JSX.Element {
  const router = useRouter()
  const { setLocale } = useLocale()
  useEffect(() => {
    if (spoken) setLocale(spoken)
  }, [setLocale, spoken])
  const enter = useCallback(
    (projectId: string) => router.replace(`/app/projects/${encodeURIComponent(projectId)}/chat?new=1${task ? `&${PROGRAM_TASK_PARAMETER}=${task}` : ''}`),
    [router, task]
  )
  return office ? <CadDoorway onProject={enter} office={office} relink={relink} install={install} fromProgram={fromProgram} /> : <CadSwitchedOff />
}
