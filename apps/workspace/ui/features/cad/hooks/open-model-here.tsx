'use client'

import { createContext, useContext, type JSX, type ReactNode } from 'react'
import type { CadOffice } from '../lib/office'
import { OpenModelProvider, useOpenModel } from './open-model'

const OfficeContext = createContext<CadOffice | null>(null)

/** The office of the pages below; null where it has no CAD connection, and then nothing below asks for one. */
export const CadOfficeProvider = OfficeContext.Provider

/** Looks at the connection only while something that shows a model is on the page. */
export function OpenModelHere({ projectId, children }: { projectId: string | null; children: ReactNode }): JSX.Element {
  const known = useOpenModel()
  const office = useContext(OfficeContext)
  if (known || !office || projectId === null) return <>{children}</>
  return (
    <OpenModelProvider projectId={projectId} office={office}>
      {children}
    </OpenModelProvider>
  )
}
