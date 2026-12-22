import 'server-only'
import type { BimComparison } from '@/lib/bim/compare'
import { compareModels } from '@/lib/bim/compare'
import { extractIfcModel } from '@/lib/bim/extract'
import type { BimElement } from '@/lib/bim/types'
import type { CadModel, CadState } from '@/lib/db/schema/cad'
import type { CadStateList } from './piece'
import { ifcOf, loadPieces, placeOf } from './state-service'
import { ifcIdOfGuid } from './step-writer'

export const SHAPE_FIELD = 'shape'

export interface ListDifference {
  before: CadStateList
  after: CadStateList
  same: number
}

/** The elements whose piece is another one, or is only in one of the two lists. */
export function listDifference(before: CadStateList, after: CadStateList): ListDifference {
  const kept = Object.keys(after).filter((guid) => before[guid] === after[guid])
  const same = new Set(kept)
  const without = (list: CadStateList): CadStateList => Object.fromEntries(Object.entries(list).filter(([guid]) => !same.has(guid)))
  return { before: without(before), after: without(after), same: kept.length }
}

async function elementsOf(model: CadModel, state: CadState, elements: CadStateList): Promise<BimElement[]> {
  if (Object.keys(elements).length === 0) return []
  const ifc = await ifcOf(model, { frame: state.frame, elements }, state.createdAt, model.name)
  const read = await extractIfcModel(ifc.buffer.slice(ifc.byteOffset, ifc.byteOffset + ifc.byteLength) as ArrayBuffer, model.name)
  return read.elements
}

const total = (state: CadState): number => Object.keys(state.elements).length

/** Which elements changed is known from the two lists; only those are read, so an earlier state needs no index of its own. */
export async function compareStates(model: CadModel, base: CadState, revision: CadState): Promise<BimComparison> {
  const { before, after, same } = listDifference(base.elements, revision.elements)
  const [was, is] = await Promise.all([elementsOf(model, base, before), elementsOf(model, revision, after)])
  const found = compareModels({ base: was, revision: is })
  const told = new Set(found.changed.map(({ globalId }) => globalId))
  const reshaped = await movedOnly(model, before, after, is.filter(({ globalId }) => !told.has(globalId)))
  return {
    ...found,
    changed: [...found.changed, ...reshaped],
    counts: { ...found.counts, changed: found.counts.changed + reshaped.length },
    unchangedCount: same + found.unchangedCount - reshaped.length,
    totals: { base: total(base), revision: total(revision) },
  }
}

async function movedOnly(model: CadModel, before: CadStateList, after: CadStateList, silent: readonly BimElement[]): Promise<BimComparison['changed']> {
  const guids = new Map(Object.keys(after).filter((guid) => before[guid]).map((guid) => [ifcIdOfGuid(guid), guid]))
  const both = silent.filter(({ globalId }) => guids.has(globalId))
  const hashes = both.flatMap(({ globalId }) => {
    const guid = guids.get(globalId) as string
    return [before[guid], after[guid]]
  })
  const pieces = await loadPieces(placeOf(model), hashes)
  const shapeOf = (hash: string): string => JSON.stringify(pieces.get(hash)?.bodies)
  return both
    .filter(({ globalId }) => {
      const guid = guids.get(globalId) as string
      return shapeOf(before[guid]) !== shapeOf(after[guid])
    })
    .map(({ globalId, ifcType, name, storeyName }) => ({
      globalId,
      ifcType,
      name,
      storeyName,
      changes: [{ field: SHAPE_FIELD, before: null, after: null, delta: null }],
    }))
}
