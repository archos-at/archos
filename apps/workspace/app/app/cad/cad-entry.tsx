'use client'

import { useCallback, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { CadDoorway } from '@/features/cad'

export function CadEntry(): JSX.Element {
  const router = useRouter()
  const enter = useCallback(
    (projectId: string) => router.replace(`/app/projects/${encodeURIComponent(projectId)}/chat`),
    [router]
  )
  return <CadDoorway onProject={enter} />
}
