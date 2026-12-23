'use client'

import { createContext, useContext } from 'react'
import type { CadFields } from '@/lib/cad/picture'

const ToldFields = createContext<CadFields>({})

/** What the CAD program told about the fields of the change on this card. */
export const ToldFieldsProvider = ToldFields.Provider
export const useToldFields = (): CadFields => useContext(ToldFields)
