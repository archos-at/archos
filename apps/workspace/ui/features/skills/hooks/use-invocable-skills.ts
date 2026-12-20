'use client'

import { useEffect, useRef, useState } from 'react'
import { listInvocableSkills, type InvocableSkill } from '@/adapters/api/skills-client'

export interface InvocableSkillsState {
  skills: InvocableSkill[]
  loading: boolean
  loaded: boolean
  available: boolean
}

export function useInvocableSkills(enabled: boolean, projectId?: string | null): InvocableSkillsState {
  const [skills, setSkills] = useState<InvocableSkill[]>([])
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [available, setAvailable] = useState(false)
  const requested = useRef<string | null>(null)

  useEffect(() => {
    const reach = projectId ?? ''
    if (!enabled || requested.current === reach) return
    requested.current = reach
    let cancelled = false

    setLoading(true)
    listInvocableSkills(projectId ?? undefined)
      .then((result) => {
        if (cancelled) return
        setSkills(result)
        setAvailable(true)
      })
      .catch(() => {
        if (cancelled) return
        setSkills([])
        setAvailable(false)
      })
      .finally(() => {
        if (cancelled) return
        setLoading(false)
        setLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [enabled, projectId])

  return { skills, loading, loaded, available }
}
