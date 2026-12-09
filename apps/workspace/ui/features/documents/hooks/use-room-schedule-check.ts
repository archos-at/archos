'use client'

import { useCallback, useMemo, useRef, useState } from 'react'
import { fetchListingPages } from '@/features/documents/lib/fetch-listing-pages'
import { compareWithRoomSchedule, RoomScheduleCompareError } from '@/lib/documents/room-schedule-compare-client'
import { isScheduleFile, type RoomScheduleComparison } from '@/lib/documents/room-schedule-compare-wire'
import { findings, type Finding } from '../lib/room-schedule-findings'

export type CheckPhase = 'closed' | 'picking' | 'running' | 'done' | 'failed'

export interface ScheduleCandidate {
  id: string
  filename: string
}

const SCHEDULE_FILE_NAME_WORDS = /raumbuch|raumprogramm|fl(ä|ae)che|room|area|schedule/i

const rank = (candidate: ScheduleCandidate): number =>
  (candidate.filename.toLowerCase().endsWith('.pdf') ? 2 : 0) + (SCHEDULE_FILE_NAME_WORDS.test(candidate.filename) ? 0 : 1)

export function scheduleCandidates(rows: readonly unknown[], documentId: string): ScheduleCandidate[] {
  return rows
    .filter(
      (row): row is ScheduleCandidate =>
        typeof row === 'object' &&
        row !== null &&
        typeof (row as ScheduleCandidate).id === 'string' &&
        typeof (row as ScheduleCandidate).filename === 'string'
    )
    .filter((row) => row.id !== documentId && isScheduleFile(row.filename))
    .map(({ id, filename }) => ({ id, filename }))
    .sort((a, b) => rank(a) - rank(b) || a.filename.localeCompare(b.filename))
}

export function useRoomScheduleCheck({ projectId, documentId }: { projectId: string; documentId: string }) {
  const [phase, setPhase] = useState<CheckPhase>('closed')
  const [candidates, setCandidates] = useState<ScheduleCandidate[] | 'loading' | 'error'>('loading')
  const [schedule, setSchedule] = useState<ScheduleCandidate | null>(null)
  const [result, setResult] = useState<RoomScheduleComparison | null>(null)
  const [failure, setFailure] = useState<string>('default')
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const attempt = useRef(0)

  const loadCandidates = useCallback(() => {
    setCandidates('loading')
    fetchListingPages<unknown>(`/api/documents?projectId=${encodeURIComponent(projectId)}`)
      .then(({ documents }) => setCandidates(scheduleCandidates(documents, documentId)))
      .catch(() => setCandidates('error'))
  }, [projectId, documentId])

  const choose = useCallback(() => {
    setPhase('picking')
    loadCandidates()
  }, [loadCandidates])

  const open = useCallback(() => (result ? setPhase('done') : choose()), [result, choose])

  const run = useCallback(
    async (picked: ScheduleCandidate) => {
      const mine = ++attempt.current
      setSchedule(picked)
      setPhase('running')
      setActiveKey(null)
      try {
        const answer = await compareWithRoomSchedule(projectId, { plans: [{ documentId }], scheduleId: picked.id })
        if (mine !== attempt.current) return
        setResult(answer)
        setPhase('done')
      } catch (error) {
        if (mine !== attempt.current) return
        setFailure(error instanceof RoomScheduleCompareError && error.reason ? error.reason : 'default')
        setPhase('failed')
      }
    },
    [projectId, documentId]
  )

  const retry = useCallback(() => (schedule ? void run(schedule) : choose()), [schedule, run, choose])
  const close = useCallback(() => {
    attempt.current += 1
    setPhase('closed')
    setActiveKey(null)
  }, [])
  const cancelPick = useCallback(() => setPhase(result ? 'done' : 'closed'), [result])

  const items: Finding[] = useMemo(() => (result ? findings(result) : []), [result])

  return { phase, candidates, schedule, result, items, failure, activeKey, setActiveKey, open, choose, cancelPick, run, retry, close }
}

export type RoomScheduleCheck = ReturnType<typeof useRoomScheduleCheck>
