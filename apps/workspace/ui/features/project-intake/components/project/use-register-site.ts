'use client'

import { useEffect, useState } from 'react'
import type { SiteResolutionClient } from '@/lib/site-resolution/client'
import type { RegisterSite } from '@/lib/site-resolution/wire'

export function useRegisterSite(client: SiteResolutionClient, label: string | null): RegisterSite | null {
  const [found, setFound] = useState<{ label: string; site: RegisterSite } | null>(null)
  useEffect(() => {
    if (!label) return
    const controller = new AbortController()
    client
      .resolve(label, { signal: controller.signal })
      .then((answer) => {
        if (!controller.signal.aborted && answer !== 'off' && answer.status === 'verified') setFound({ label, site: answer.site })
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [client, label])
  return found && found.label === label ? found.site : null
}
