'use client'

import type { JSX } from 'react'
import { useOffline } from 'next/offline'
import { useOnline } from '@/hooks/use-online'
import { CloudOff } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'

export function OfflineNotice(): JSX.Element {
  const online = useOnline()
  const jumpIsHeld = useOffline()
  const t = useTranslations(navCopy)
  return (
    <div role="status" className="pointer-events-none fixed max-md:hidden inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center px-4">
      {(!online || jumpIsHeld) && (
        <p className="animate-arrive bg-popover text-popover-foreground flex items-center gap-2 rounded-overlay px-4 py-2.5 text-sm shadow-md">
          <CloudOff className="text-warning size-4 shrink-0" aria-hidden />
          {t(online ? 'serverUnreachable' : 'offline')}
        </p>
      )}
    </div>
  )
}
