'use client'

import type { CadWorkView } from '@/lib/cad/wire'
import type { CadProblem } from '../lib/client'
import { useCadClient } from './client-context'
import { useCadEvents } from './use-cad-events'
import { useLiveResource } from './use-live-resource'

/** How an export that outlived its request went; `callId` is null when there is none to follow. */
export function useCadWork(
  projectId: string | null,
  callId: string | null
): { work: CadWorkView | null; problem: CadProblem | null } {
  const client = useCadClient()
  const key = projectId && callId ? `${projectId}:${callId}` : null
  const { data, problem, reload } = useLiveResource(key, (signal) =>
    client.work(projectId ?? '', callId ?? '', signal)
  )
  useCadEvents(
    (event) => {
      if (event.kind === 'cad.call' && event.callId === callId) void reload()
    },
    () => void reload()
  )
  return { work: data, problem }
}
