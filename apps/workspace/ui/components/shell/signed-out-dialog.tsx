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
import { fetchUnheld, holdSignedOutRequests } from '@/shared/session/hold-signed-out-requests'
import { endSignInWait, signInWait } from '@/shared/session/sign-in-wait'
import { useSignInWait } from '@/shared/hooks/use-sign-in-wait'
import { SIGNED_IN_CHANNEL, SIGN_IN_BESIDE_THE_PAGE } from '@/shared/session/sign-in-beside'

const SESSION_URL = '/api/user/session'

type Identity = { userId: string; organizationId: string | null }

async function whoIsSignedIn(): Promise<Identity | 'other' | 'nobody'> {
  const answer = await fetchUnheld(SESSION_URL, { cache: 'no-store' }).catch(() => null)
  if (answer?.ok) return (await answer.json()) as Identity
  return answer?.status === 403 ? 'other' : 'nobody'
}

function focusTheDialogItself(event: Event): void {
  event.preventDefault()
  if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus()
}

export function SignedOutDialog(): JSX.Element {
  const t = useTranslations(presenceCopy)
  const wait = useSignInWait()
  const signedOut = wait !== 'none'
  const { user, organizationId } = useAuth()
  const userId = user?.id

  useLayoutEffect(holdSignedOutRequests, [])

  useEffect(() => {
    if (!signedOut) return
    const check = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return
      const now = await whoIsSignedIn()
      if (now === 'nobody' || signInWait() === 'none') return
      const samePerson = now !== 'other' && now.userId === userId && now.organizationId === (organizationId ?? null)
      if (samePerson) endSignInWait('signed-in')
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
          <DialogDescription>{t('signedOut.description')}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="secondary" data-attr="signed-out-sign-in-postpone" onClick={() => endSignInWait('postponed')}>
            {t('signedOut.later')}
          </Button>
          <Button asChild data-attr="signed-out-sign-in-open">
            <a href={SIGN_IN_BESIDE_THE_PAGE} target="_blank" rel="opener">
              {t('signedOut.signIn')}
            </a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
