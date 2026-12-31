import { notFound } from 'next/navigation'
import { type ReactNode } from 'react'
import { WorkspaceData } from '../workspace-data'
import { DevOffer } from './_fixtures/dev-offer'

export default function DevLayout({ children }: { children: ReactNode }): ReactNode {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <DevOffer>
      {children}
      <WorkspaceData />
    </DevOffer>
  )
}
