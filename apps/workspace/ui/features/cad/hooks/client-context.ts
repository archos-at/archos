'use client'

import { createContext, useContext } from 'react'
import { HTTP_CAD_CLIENT, type CadClient } from '../lib/client'

const CadClientContext = createContext<CadClient>(HTTP_CAD_CLIENT)

export const CadClientProvider = CadClientContext.Provider

export const useCadClient = (): CadClient => useContext(CadClientContext)
