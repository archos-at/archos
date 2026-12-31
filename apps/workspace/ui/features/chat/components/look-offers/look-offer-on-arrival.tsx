'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { FadeIn, motionEntrance, motionInstant } from '@/components/motion'
import { Button } from '@/components/ui/button'
import {
  APPEARANCE_PATH,
  DesignSystemSamplePage,
  LookFileButton,
  exampleLook,
  standardLook,
  useLookOffered,
  useOfficeLook,
} from '@/features/design-systems/office-look'
import { useTranslations } from '@/i18n'
import { designSystemsCopy } from '@/i18n/namespaces/design-systems'
import { useChatStore } from '../../store'

const WIDE = 'max-sm:h-11 max-sm:flex-1'

/** On an empty chat, while the office's files still get the standard look. Turning the chat temporary hides it and keeps its room, so the greeting stays where it is. */
export function LookOfferOnArrival(): JSX.Element | null {
  const t = useTranslations(designSystemsCopy)
  const { officeName, designsInChat, decline } = useOfficeLook()
  const offered = useLookOffered('arrival', null, true)
  const temporary = useChatStore((state) => state.composerTemporary)
  const [made, setMade] = useState(false)
  if (offered && !temporary && !made) setMade(true)
  if (!offered || !made) return null
  const ask = (text: string, files: File[] = []): void => useChatStore.getState().askThroughComposer(text, files)
  const pair = [
    ['now', standardLook(officeName ?? '')],
    ['example', exampleLook(officeName ?? '')],
  ] as const
  return (
    <FadeIn
      inert={temporary}
      aria-hidden={temporary || undefined}
      animate={{ opacity: temporary ? 0 : 1, y: 0 }}
      transition={temporary ? motionInstant : motionEntrance}
      className="bg-sheet rounded-surface relative mx-auto flex w-full max-w-xl items-center gap-5 p-4 shadow-sm max-sm:flex-col max-sm:items-stretch max-sm:gap-4"
      data-testid="look-offer-arrival"
    >
      <div className="bg-desk rounded-inline flex shrink-0 justify-center gap-3 p-3">
        {pair.map(([label, design]) => (
          <figure key={label} className="flex w-24 flex-col items-center gap-1.5">
            <DesignSystemSamplePage design={design} />
            <figcaption className="text-meta text-muted-foreground">{t(`offer.${label}`)}</figcaption>
          </figure>
        ))}
      </div>
      <div className="flex min-w-0 flex-1 flex-col items-start gap-3 sm:pr-6">
        <p className="text-sm font-medium text-balance">
          {officeName ? t('offer.title', { office: officeName }) : t('offer.titleUnnamed')}
        </p>
        <div className="flex flex-wrap gap-2 max-sm:w-full">
          {designsInChat ? (
            <>
              <LookFileButton variant="secondary" size="sm" className={WIDE} onFiles={(files) => ask(t('ask.fromFile.office'), files)} />
              <Button variant="ghost" size="sm" className={WIDE} data-attr="appearance-offer-ask" onClick={() => ask(t('ask.create.office'))}>
                {t('invite.withoutFile')}
              </Button>
            </>
          ) : (
            <Button asChild variant="secondary" size="sm" className={WIDE} data-attr="appearance-offer-open">
              <Link href={APPEARANCE_PATH}>{t('invite.byHandOnly')}</Link>
            </Button>
          )}
        </div>
      </div>
      <Button
        variant="ghost"
        size="icon"
        className="absolute top-1.5 right-1.5 size-8 max-sm:top-5 max-sm:right-5"
        data-attr="appearance-offer-dismiss"
        aria-label={t('offer.dismiss')}
        onClick={() => decline('arrival')}
      >
        <X aria-hidden />
      </Button>
    </FadeIn>
  )
}
