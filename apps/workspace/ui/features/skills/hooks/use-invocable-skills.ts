'use client'

import { useEffect, useRef, useState } from 'react'
import { listInvocableSkills, type InvocableSkill } from '@/adapters/api/skills-client'

export interface InvocableSkillsState {
  skills: InvocableSkill[]
  loading: boolean
  available: boolean
}

export function useInvocableSkills(enabled: boolean, projectId?: string | null): InvocableSkillsState {
  const [skills, setSkills] = useState<InvocableSkill[]>([])
  const [loading, setLoading] = useState(false)
  const [available, setAvailable] = useState(false)
  const loadedReach = useRef<string | null>(null)

  useEffect(() => {
    const reach = projectId ?? ''
    if (!enabled || loadedReach.current === reach) return
    let cancelled = false

    setLoading(true)
    listInvocableSkills(projectId ?? undefined)
      .then((result) => {
        if (cancelled) return
        loadedReach.current = reach
        setSkills(result)
        setAvailable(true)
      })
      .catch(() => {
        if (cancelled) return
        setSkills([])
        setAvailable(false)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      setLoading(false)
    }
  }, [enabled, projectId])

  return { skills, loading, available }
}
