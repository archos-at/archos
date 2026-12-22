'use client'

import { useState, type JSX } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { FadeIn } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { APPEARANCE_PATH } from '../lib/appearance-path'
import { holdsNewestFile } from '../lib/last-file-draft'
import { useLookOffered, useOfficeLook } from './office-look-provider'

const OFFER_BUTTON = 'max-sm:order-last max-sm:h-11 max-sm:w-full'

/** Beside the first finished file, where a person sees that it does not look like their office. */
export function LookOfferUnderFile({ messageId, path }: { messageId?: string; path: string }): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const { designsInChat, decline } = useOfficeLook()
  const projectId = useChatStore((state) => state.projectId)
  const newest = useChatStore(
    (state) =>
      messageId !== undefined &&
      !state.isStreaming &&
      !state.currentConversation?.temporary &&
      holdsNewestFile(state.currentConversation?.messages ?? [], messageId, path)
  )
  const [asked, setAsked] = useState(false)
  const offered = useLookOffered(projectId, newest)
  if (!newest || !offered || asked) return null
  return (
    <FadeIn
      className="border-border -mb-2 flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2"
      data-testid="look-offer-file"
    >
      <p className="text-muted-foreground min-w-0 flex-1 text-sm">{t('offer.standard')}</p>
      {designsInChat ? (
        <Button
          variant="secondary"
          size="sm"
          className={OFFER_BUTTON}
          data-attr="appearance-offer-ask"
          onClick={() => {
            setAsked(true)
            useChatStore.getState().askThroughComposer(t('ask.create.office'))
          }}
        >
          {t('offer.makeOurs')}
        </Button>
      ) : (
        <Button asChild variant="secondary" size="sm" className={OFFER_BUTTON} data-attr="appearance-offer-open">
          <Link href={APPEARANCE_PATH}>{t('offer.makeOurs')}</Link>
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon"
        className="size-8"
        data-attr="appearance-offer-dismiss"
        aria-label={t('offer.dismiss')}
        onClick={decline}
      >
        <X aria-hidden />
      </Button>
    </FadeIn>
  )
}
