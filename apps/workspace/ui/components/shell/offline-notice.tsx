'use client'

import { useEffect, type JSX } from 'react'
import { useOnline } from '@/hooks/use-online'
import { CloudOff } from 'lucide-react'
import { useTranslations } from '@/i18n'
import { navCopy } from '@/i18n/namespaces/nav'

function leavesThePage(event: MouseEvent): boolean {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link?.href || link.target === '_blank' || link.hasAttribute('download')) return false
  const to = new URL(link.href)
  const here = window.location
  return to.origin === here.origin && (to.pathname !== here.pathname || to.search !== here.search)
}

/** Without a connection the browser puts its error page where the open page was. */
function useHoldsLinks(held: boolean): void {
  useEffect(() => {
    if (!held) return
    const hold = (event: MouseEvent): void => {
      if (leavesThePage(event)) event.preventDefault()
    }
    document.addEventListener('click', hold, { capture: true })
    return () => document.removeEventListener('click', hold, { capture: true })
  }, [held])
}

export function OfflineNotice(): JSX.Element {
  const online = useOnline()
  const t = useTranslations(navCopy)
  useHoldsLinks(!online)
  return (
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[max(0.75rem,env(safe-area-inset-top))] z-50 flex justify-center px-4">
      {!online && (
        <p className="bg-popover text-popover-foreground flex items-center gap-2 rounded-overlay px-4 py-2.5 text-sm shadow-md">
          <CloudOff className="text-warning size-4 shrink-0" aria-hidden />
          {t('offline')}
        </p>
      )}
    </div>
  )
}
