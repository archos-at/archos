import { z } from 'zod'

/** Where a carry on arrival left a pin: where the comparison placed it, at its old share of the page, or on a sheet that went. */
export const CARRY_PLACES = ['placed', 'unchecked', 'sheet_gone'] as const
export type CarryPlace = (typeof CARRY_PLACES)[number]

export interface CarryBefore {
  versionId: string | null
  page: number
  x: number
  y: number
  w: number | null
  h: number | null
}

export const carryViewFields = {
  carryPlace: z.enum(CARRY_PLACES).nullable().optional(),
  canUndoCarry: z.boolean().optional(),
}

interface Undoable {
  carryPlace: CarryPlace | null
  carryBefore: CarryBefore | null
  carriedFromId: string | null
  status: string
}

/** An open row a new Fassung carried always goes back: in place to its old Fassung, across by dismissing the copy. */
export function carryUndoable(record: Undoable): boolean {
  if (!record.carryPlace || record.status !== 'open') return false
  return record.carryBefore != null || record.carriedFromId != null
}
