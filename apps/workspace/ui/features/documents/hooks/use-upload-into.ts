'use client'

import { createContext, useContext } from 'react'

export type UploadInto = (folderId: string) => void

export const UploadIntoContext = createContext<UploadInto | null>(null)

export function useUploadInto(): UploadInto | null {
  return useContext(UploadIntoContext)
}
