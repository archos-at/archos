import type { EditionRef } from '@/lib/base-knowledge/wire/time'
import { inInterval } from '../chain/territory-chain'
import type { EditionBindings } from '../context/resolve'

export type BoundEditionAnswer =
  | { status: 'determined'; edition: EditionRef }
  | { status: 'undetermined'; reason: 'ambiguous_editions'; editionIds: string[] }

export function editionBoundOn(
  held: EditionBindings,
  workId: string,
  chain: readonly string[],
  day: string
): BoundEditionAnswer | null {
  const sites = new Set(chain)
  const found = held.bindings.flatMap((binding) => {
    const edition = held.editions.find((candidate) => candidate.id === binding.editionId)
    const binds =
      edition?.workId === workId &&
      inInterval(day, binding.validFrom, binding.validTo) &&
      binding.territoryIds.some((id) => sites.has(id))
    return edition && binds
      ? [{ id: edition.id, label: edition.label, inForceFrom: binding.validFrom, inForceTo: binding.validTo }]
      : []
  })
  const distinct = [...new Map(found.map((edition) => [edition.id, edition])).values()]
  const [only] = distinct
  if (!only) return null
  if (distinct.length > 1)
    return { status: 'undetermined', reason: 'ambiguous_editions', editionIds: distinct.map((edition) => edition.id).sort() }
  return { status: 'determined', edition: only }
}
