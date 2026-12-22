'use client'

import { useEffect, type JSX } from 'react'
import Link from 'next/link'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PAGE_TITLE_CLASS } from '@/components/ui/page-header'
import { useTranslations } from '@/i18n'
import { presenceCopy } from '@/i18n/namespaces/presence'
import { SIGNED_IN_CHANNEL } from '@/shared/session/sign-in-beside'

export default function SignedInAgainPage(): JSX.Element {
  const t = useTranslations(presenceCopy)
  useEffect(() => {
    const channel = new BroadcastChannel(SIGNED_IN_CHANNEL)
    channel.postMessage(null)
    channel.close()
    window.close()
  }, [])
  return (
    <main className="bg-muted flex min-h-dvh flex-col items-center justify-center p-4 sm:p-8">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-start gap-4 pt-6">
          <h1 className={PAGE_TITLE_CLASS}>{t('signedIn.title')}</h1>
          <p className="text-muted-foreground text-sm">{t('signedIn.description')}</p>
          <Button asChild variant="secondary" data-attr="signed-in-home-open">
            <Link href="/app">{t('signedIn.home')}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  )
}
