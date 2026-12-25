'use client'

import { createContext, useContext } from 'react'
import type { CadFields } from '@/lib/cad/picture'
import type { CadChangeRow, CadChangeView } from '@/lib/cad/wire'

export interface ToldFields {
  fields: CadFields
  /** One unit for a field on the whole card: the one its largest value needs. */
  largest: ReadonlyMap<string, number>
}

const Told = createContext<ToldFields>({ fields: {}, largest: new Map() })

export function largestOf(rows: readonly Pick<CadChangeRow, 'field' | 'before' | 'after'>[]): Map<string, number> {
  const largest = new Map<string, number>()
  for (const { field, before, after } of rows) {
    const sizes = [before, after].flatMap((value) => (typeof value === 'number' ? [Math.abs(value)] : []))
    if (field && sizes.length > 0) largest.set(field, Math.max(largest.get(field) ?? 0, ...sizes))
  }
  return largest
}

export const toldBy = ({ picture, changes }: Pick<CadChangeView, 'picture' | 'changes'>): ToldFields => ({
  fields: picture?.fields ?? {},
  largest: largestOf(changes),
})

export const ToldFieldsProvider = Told.Provider
export const useToldFields = (): ToldFields => useContext(Told)
