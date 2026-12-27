'use client'

import { useEffect, useLayoutEffect, type JSX } from 'react'
import { useAuth } from '@/adapters/auth'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { presenceCopy } from '@/i18n/namespaces/presence'
import { holdSignedOutRequests } from '@/shared/session/hold-signed-out-requests'
import { endSignInWait, signInWait } from '@/shared/session/sign-in-wait'
import { useSignInLink } from '@/shared/hooks/use-sign-in-link'
import { useSignInWait } from '@/shared/hooks/use-sign-in-wait'
import { isSamePerson, setPageOwner } from '@/shared/session/page-owner'
import { whoIsSignedIn } from '@/shared/session/who-is-signed-in'
import { SIGNED_IN_CHANNEL } from '@/shared/session/sign-in-beside'

function focusTheDialogItself(event: Event): void {
  event.preventDefault()
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
}

export function SignedOutDialog(): JSX.Element {
  const t = useTranslations(presenceCopy)
  const wait = useSignInWait()
  const signedOut = wait !== 'none'
  const { inside, ...link } = useSignInLink(wait === 'asking')
  const { authRequired, user, organizationId } = useAuth()
  const userId = user?.id

  useLayoutEffect(holdSignedOutRequests, [])

  useEffect(() => {
    if (authRequired && userId) setPageOwner({ userId, organizationId: organizationId ?? null })
  }, [authRequired, userId, organizationId])

  useEffect(() => {
    if (!signedOut) return
    const check = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return
      const now = await whoIsSignedIn()
      if (now === 'nobody' || now === 'unknown' || signInWait() === 'none') return
      if (userId && isSamePerson(now, { userId, organizationId: organizationId ?? null })) endSignInWait('signed-in')
      else window.location.reload()
    }
    const checkNow = (): void => void check()
    const channel = new BroadcastChannel(SIGNED_IN_CHANNEL)
    channel.addEventListener('message', checkNow)
    window.addEventListener('focus', checkNow)
    document.addEventListener('visibilitychange', checkNow)
    return () => {
      channel.close()
      window.removeEventListener('focus', checkNow)
      document.removeEventListener('visibilitychange', checkNow)
    }
  }, [signedOut, userId, organizationId])

  return (
    <Dialog open={wait === 'asking'} onOpenChange={(next) => !next && endSignInWait('postponed')}>
      <DialogContent onOpenAutoFocus={focusTheDialogItself}>
        <DialogHeader>
          <DialogTitle>{t('signedOut.title')}</DialogTitle>
          <DialogDescription>{t(inside ? 'signedOut.descriptionInside' : 'signedOut.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="secondary" data-attr="signed-out-sign-in-postpone" onClick={() => endSignInWait('postponed')}>
            {t('signedOut.later')}
          </Button>
          <Button asChild data-attr="signed-out-sign-in-open">
            <a {...link}>
              {t('signedOut.signIn')}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
