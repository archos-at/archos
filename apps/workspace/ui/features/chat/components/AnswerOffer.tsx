'use client'

import { useEffect, useState, type JSX } from 'react'
import Link from 'next/link'
import { Box, CircleHelp, ListTodo, PenLine, Repeat, Ruler, type LucideIcon } from 'lucide-react'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useChatStore } from '@/features/chat/store'
import { useFeatureOffers } from '@/features/feature-offers/offers-provider'
import { useTranslations } from '@/i18n'
import { featuresCopy } from '@/i18n/namespaces/features'
import { helpOfFeature } from '@/lib/features/help-paths'
import { offerUnder, type Offer, type OfferedFeature, type SettledAnswer } from '@/lib/features/offers'
import { cn } from '@/lib/utils'
import { HandOverDialog } from './HandOverDialog'

export interface AnswerUnderOffer {
  settled: SettledAnswer
  messageId: string
  last: boolean
  conversationId: string | null
  projectId: string | null
  inShort: () => string
}

const ICONS: Record<OfferedFeature, LucideIcon> = {
  'docs.measure_rooms': Ruler,
  'model.check': Box,
  'automation.tasks': Repeat,
  'docs.annotations': ListTodo,
  'docs.agent_authored': PenLine,
}

/** The offer that stands under this answer; the one just taken stays until the reader moves on, so nothing jumps under the click. */
export function useOfferUnder(answer: AnswerUnderOffer | undefined): { offer: Offer | undefined; take: () => void } {
  const { reader, shown, taken } = useFeatureOffers()
  const [justTaken, setJustTaken] = useState<Offer>()
  const messageId = answer?.messageId
  const offer = answer && offerUnder(answer.settled, answer, reader)
  const feature = justTaken ? undefined : offer?.feature
  useEffect(() => {
    if (feature && messageId) shown(feature, messageId)
  }, [feature, messageId, shown])
  const standing = justTaken ?? offer
  const take = (): void => {
    if (!standing || !messageId || justTaken) return
    setJustTaken(standing)
    taken(standing.feature, messageId)
  }
  return { offer: standing, take }
}

export function AnswerOffer({ offer, answer, onTake }: { offer: Offer; answer: AnswerUnderOffer; onTake: () => void }): JSX.Element {
  const t = useTranslations(featuresCopy)
  const setComposerPrefill = useChatStore((s) => s.setComposerPrefill)
  const [handing, setHanding] = useState<string | null>(null)
  const { feature, opens } = offer
  const { conversationId, projectId, messageId } = answer
  const Icon = ICONS[feature]

  const take = (): void => {
    if (opens === 'ask') setComposerPrefill(t(`offers.${feature}.ask`))
    else setHanding(answer.inShort())
    onTake()
  }

  return (
    <div
      className="group/offer rounded-control bg-card hover:bg-sheet-hover duration-quick flex w-fit max-w-full items-start shadow-xs transition-colors ease-out motion-reduce:transition-none"
      data-testid="answer-offer"
      data-feature={feature}
    >
      <button
        type="button"
        data-attr="answer-offer-take"
        onClick={take}
        className={cn('rounded-control flex min-w-0 items-start gap-3 py-2.5 pr-2 pl-3.5 text-left', FOCUS_RING)}
      >
        <Icon className="text-subtle group-hover/offer:text-foreground mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm font-medium">{t(`offers.${feature}.title`)}</span>
          <span className="text-muted-foreground card-caption">{t(`offers.${feature}.hint`)}</span>
        </span>
      </button>
      <Link
        href={helpOfFeature(feature)}
        data-attr="answer-offer-help"
        aria-label={t('offerHelp', { feature: t(`names.${feature}`) })}
        title={t('offerHelp', { feature: t(`names.${feature}`) })}
        className={cn(
          'text-subtle hover:text-foreground rounded-control flex size-9 shrink-0 items-center justify-center pointer-coarse:size-11',
          FOCUS_RING,
        )}
      >
        <CircleHelp className="size-4" aria-hidden="true" />
      </Link>
      {handing !== null && conversationId && projectId && (
        <HandOverDialog from={{ projectId, conversationId, messageId, text: handing }} onClose={() => setHanding(null)} />
      )}
    </div>
  )
}
