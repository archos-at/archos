'use client'

import type { JSX } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import standardDesign from '@/shared/document-design/default/design.json'
import type { DesignJson } from '@/adapters/api/design-systems-client'
import { FadeIn } from '@/components/motion'
import { Button } from '@/components/ui/button'
import { useChatStore } from '@/features/chat/store'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { DesignSystemSamplePage } from '../components/design-system-sample-page'
import { LookFileButton } from '../components/look-file-button'
import { APPEARANCE_PATH } from '../lib/appearance-path'
import { useLookOffered, useOfficeLook } from './office-look-provider'

/** On an empty chat, while the office's files still get the standard look. */
export function LookOfferOnArrival(): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const { officeName, designsInChat, decline } = useOfficeLook()
  const offered = useLookOffered(null, true)
  const temporary = useChatStore((state) => state.composerTemporary)
  if (!offered || temporary) return null
  const design = { ...(standardDesign as unknown as DesignJson), name: officeName ?? '' }
  const start = (files: File[]): void =>
    useChatStore.getState().askThroughComposer(t('ask.fromFile.office'), files)
  return (
    <FadeIn
      className="bg-sheet rounded-surface relative mx-auto flex w-full max-w-xl items-center gap-4 p-4 shadow-sm"
      data-testid="look-offer-arrival"
    >
      <div className="bg-desk rounded-inline shrink-0 p-2">
        <DesignSystemSamplePage design={design} className="w-[72px]" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3 pr-8">
        <p className="text-sm font-medium text-balance">
          {officeName ? t('offer.title', { office: officeName }) : t('offer.titleUnnamed')}
        </p>
        {designsInChat ? (
          <LookFileButton variant="secondary" size="sm" onFiles={start} />
        ) : (
          <Button asChild variant="secondary" size="sm" data-attr="appearance-offer-open">
            <Link href={APPEARANCE_PATH}>{t('invite.byHandOnly')}</Link>
          </Button>
        )}
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-1.5 right-1.5 size-8"
        data-attr="appearance-offer-dismiss"
        aria-label={t('offer.dismiss')}
        onClick={decline}
      >
        <X aria-hidden />
      </Button>
    </FadeIn>
  )
}
