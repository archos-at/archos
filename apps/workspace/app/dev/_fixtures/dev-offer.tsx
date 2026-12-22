'use client'

import { useEffect, useState, type JSX, type ReactNode } from 'react'
import { CadWayIn } from '@/components/shell/cad-way-in'
import { CadOfferProvider } from '@/features/cad'

/** `?offer=1`: the page as a person sees it who has never heard of the CAD program's window. */
export function DevOffer({ children }: { children: ReactNode }): JSX.Element {
  const [offered, setOffered] = useState(false)
  useEffect(() => setOffered(new URLSearchParams(window.location.search).has('offer')), [])
  return (
    <CadOfferProvider offered={offered}>
      <CadWayIn open={offered}>{children}</CadWayIn>
    </CadOfferProvider>
  )
}
