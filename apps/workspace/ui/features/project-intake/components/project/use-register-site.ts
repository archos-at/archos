'use client'

import { useEffect, useState } from 'react'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'

export interface StoredRegisterAddress {
  label: string
  addressId: string
  referenceDate: string | null
}

function sameRecord(site: RegisterSite, stored: StoredRegisterAddress): boolean {
  return site.addressId === stored.addressId && (stored.referenceDate === null || site.register.referenceDate === stored.referenceDate)
}

export function useRegisterSite(client: SiteResolutionClient, stored: StoredRegisterAddress | null): RegisterSite | null {
  const label = stored?.label ?? null
  const addressId = stored?.addressId ?? null
  const referenceDate = stored?.referenceDate ?? null
  const [found, setFound] = useState<{ label: string; site: RegisterSite } | null>(null)
  useEffect(() => {
    if (!label) return
    const controller = new AbortController()
    client
      .resolve(label, { signal: controller.signal })
      .then((answer) => {
        if (controller.signal.aborted || answer === 'off' || answer.status !== 'verified' || !addressId) return
        if (sameRecord(answer.site, { label, addressId, referenceDate })) setFound({ label, site: answer.site })
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [client, label, addressId, referenceDate])
  return found && stored && found.label === stored.label && sameRecord(found.site, stored) ? found.site : null
}
