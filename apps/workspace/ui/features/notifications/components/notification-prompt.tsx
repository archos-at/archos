'use client'

import { useCallback, useEffect, useState, useSyncExternalStore, type JSX } from 'react'
import Link from 'next/link'
import { Bell, BellOff } from 'lucide-react'

import { Arrival } from '@/components/motion/height-arrival'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { notificationsCopy } from '@/i18n/namespaces/notifications'
import { cn } from '@/lib/utils'
import { usePushNotifications, type UsePushNotificationsResult } from '../hooks/use-push-notifications'

const DISMISSED_KEY = 'push-prompt.dismissed'

function readDismissed(): boolean {
  try {
    return window.localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function writeDismissed(): void {
  try {
    window.localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // Private window or blocked storage: the offer simply shows again next time.
  }
}

export const NOTIFICATION_SETTINGS_HREF = '/app/profile'

export function usePushPromptDismissal(): { dismissed: boolean; dismiss: () => void } {
  const [dismissed, setDismissed] = useState(true)
  useEffect(() => setDismissed(readDismissed()), [])
  const dismiss = useCallback(() => {
    writeDismissed()
    setDismissed(true)
  }, [])
  return { dismissed, dismiss }
}

const promptHosts = new Set<symbol>()
const promptListeners = new Set<() => void>()
function subscribePromptHosts(listener: () => void): () => void {
  promptListeners.add(listener)
  return () => promptListeners.delete(listener)
}
const promptHostsShown = (): boolean => promptHosts.size > 0
export function usePromptOnScreen(): boolean {
  return useSyncExternalStore(subscribePromptHosts, promptHostsShown, () => false)
}

export function NotificationPrompt({ className }: { className?: string }): JSX.Element | null {
  const push = usePushNotifications()
  const { dismissed, dismiss } = usePushPromptDismissal()
  useEffect(() => {
    const host = Symbol('notification-prompt')
    promptHosts.add(host)
    promptListeners.forEach((listener) => listener())
    return () => {
      promptHosts.delete(host)
      promptListeners.forEach((listener) => listener())
    }
  }, [])
  return <NotificationPromptView push={push} dismissed={dismissed} onDismiss={dismiss} className={className} />
}

export function promptIsDue(push: Pick<UsePushNotificationsResult, 'phase' | 'deviceList' | 'thisDeviceOn'>, dismissed: boolean): boolean {
  return push.phase === 'ready' && push.deviceList === 'ready' && !push.thisDeviceOn && !dismissed
}

export function NotificationPromptView({
  push,
  dismissed,
  onDismiss,
  className,
}: {
  push: UsePushNotificationsResult
  dismissed: boolean
  onDismiss: () => void
  className?: string
}): JSX.Element | null {
  const t = useTranslations(notificationsCopy)
  if (push.phase === 'denied' && !push.thisDeviceOn && !dismissed) {
    return (
      <p className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground', className)} data-testid="push-blocked">
        <BellOff className="size-4 shrink-0" aria-hidden />
        <Link href={NOTIFICATION_SETTINGS_HREF} className="underline-offset-2 hover:text-foreground hover:underline">
          {t('prompt.blocked')}
        </Link>
        <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onDismiss}>
          {t('prompt.dismiss')}
        </Button>
      </p>
    )
  }
  if (!promptIsDue(push, dismissed)) return null
  return (
    <section
      aria-label={t('prompt.title')}
      className={cn(
        'flex items-start gap-3 rounded-lg bg-card px-4 py-3.5 shadow-xs',
        'animate-in fade-in-0 duration-snap ease-out motion-reduce:animate-none',
        className
      )}
    >
      <Bell className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-sm font-medium">{t('prompt.title')}</p>
          <p className="text-pretty text-sm text-muted-foreground">{t('prompt.body')}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" loading={push.busy} onClick={() => void push.enable()} data-attr="push-enable">
            {t('prompt.turnOn')}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDismiss}>
            {t('prompt.dismiss')}
          </Button>
        </div>
        <Arrival>
          {push.error === 'enable' && (
            <p role="alert" className="text-sm text-error">
              {t('device.failed')}
            </p>
          )}
        </Arrival>
      </div>
    </section>
  )
}
