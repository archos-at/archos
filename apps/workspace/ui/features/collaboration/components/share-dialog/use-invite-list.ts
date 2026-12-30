import { useMemo, useState } from 'react'
import type { AccessReason, ResourceSharingState, ShareCandidate } from '@/lib/sharing/types'
import { isBlocked, MAX_CANDIDATES } from '../../lib/share-rules'
import { matchesEveryWord } from '@/shared/utils/every-word'

export interface InviteRow {
  candidate: ShareCandidate
  invited: boolean
}

export interface InviteList {
  query: string
  setQuery: (query: string) => void
  rows: InviteRow[]
  hasPeople: boolean
}

type Access = ReadonlyMap<string, AccessReason>

/** Who can be invited. A person invited from the list keeps their row until the next search, so nobody else's row moves. */
export function useInviteList(
  open: boolean,
  state: ResourceSharingState | null,
  candidates: readonly ShareCandidate[],
): InviteList {
  const [query, setQuery] = useState('')
  const needle = query.trim()

  const access = useMemo<Access>(
    () => new Map((state?.entries ?? []).map((entry) => [entry.person.userId, entry.reason])),
    [state],
  )

  const startedFor = [open, state?.visibility, needle].join(' ')
  const [start, setStart] = useState({ for: startedFor, access })
  if (start.for !== startedFor) setStart({ for: startedFor, access })

  const rows = useMemo(() => {
    const isInvited = (id: string): boolean => access.get(id) === 'grant' && !start.access.has(id)
    let offered = 0
    return candidates
      .filter(
        ({ person }) =>
          (!access.has(person.userId) || isInvited(person.userId)) &&
          matchesEveryWord([person.name, person.email], needle),
      )
      .sort((a, b) => Number(isBlocked(a)) - Number(isBlocked(b)) || a.person.name.localeCompare(b.person.name))
      .map((candidate) => ({ candidate, invited: isInvited(candidate.person.userId) }))
      .filter((row) => row.invited || (offered += 1) <= MAX_CANDIDATES)
  }, [candidates, needle, access, start])

  const hasPeople = candidates.some(({ person, alreadyHasAccess }) => !alreadyHasAccess || !access.has(person.userId))

  return { query, setQuery, rows, hasPeople }
}
