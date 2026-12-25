import type { EditionRef } from '@/lib/base-knowledge/wire/time'
import { inInterval } from '../chain/territory-chain'
import { runOf } from '../context/periods'
import type { BindingLaw, EditionBinding, EditionBindings } from '../context/resolve'

export type BoundEditionAnswer =
  | { status: 'determined'; edition: EditionRef; boundBy: BindingLaw[] }
  | { status: 'undetermined'; reason: 'ambiguous_editions'; editionIds: string[] }

function distinctLaws(bindings: readonly EditionBinding[]): BindingLaw[] {
  return [...new Map(bindings.map(({ law }) => [`${law.workId} ${law.provision ?? ''}`, law])).values()]
}

export function lawsBinding(held: EditionBindings, editionId: string, chain: readonly string[]): BindingLaw[] {
  const sites = new Set(chain)
  return distinctLaws(held.bindings.filter((binding) => binding.editionId === editionId && binding.territoryIds.some((id) => sites.has(id))))
}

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
    return edition && binds ? [{ edition, binding }] : []
  })
  const [first] = found
  if (!first) return null
  const editionIds = [...new Set(found.map(({ edition }) => edition.id))].sort()
  if (editionIds.length > 1) return { status: 'undetermined', reason: 'ambiguous_editions', editionIds }
  const last = found[found.length - 1] ?? first
  const run = runOf(held, last.binding, last.binding.territoryIds.find((id) => sites.has(id)) ?? '')
  return {
    status: 'determined',
    edition: { id: last.edition.id, label: last.edition.label, inForceFrom: run.from, inForceTo: run.to },
    boundBy: distinctLaws(found.map(({ binding }) => binding)),
  }
}
