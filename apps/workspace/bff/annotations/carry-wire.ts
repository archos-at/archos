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
  replies: readonly unknown[]
  photos?: readonly unknown[]
}

/** In place it always goes back; across only while nobody has answered on the newer Fassung. */
export function carryUndoable(record: Undoable): boolean {
  if (!record.carryPlace || record.status !== 'open') return false
  return record.carryBefore != null || (record.carriedFromId != null && record.replies.length === 0 && (record.photos ?? []).length === 0)
}
