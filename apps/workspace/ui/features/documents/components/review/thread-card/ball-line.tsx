'use client'

import { Arrival } from '@/components/motion/height-arrival'
import type { JSX } from 'react'
import { ArrowRight } from 'lucide-react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import { isLive, isMeasurement, type AnnotationView } from '@/lib/annotations/types'
import { PRODUCT_NAME } from '@/lib/brand'
import { cn } from '@/lib/utils'
import { hasNoted, holderOf, isChange, looksFixedOnPhoto, raisedBy } from '../../../lib/review-balls'
import { THREAD_FACE } from './message'

export type BallAsk = 'fix' | 'answer' | 'decide' | 'send' | 'confirm' | 'note'

export interface Side {
  userId: string | null
  name: string
}

/** Who handed the item on, who has it now and what they do with it: "You → Anna Berger · fix". */
export function ballOfCard(
  annotation: AnnotationView,
  me: string | null
): { from: Side; to: Side | null; ask: BallAsk } | null {
  if (isMeasurement(annotation) || (!isLive(annotation) && !isChange(annotation))) return null
  const agent = { userId: null, name: PRODUCT_NAME }
  if (isChange(annotation)) {
    if (hasNoted(annotation, me)) return null
    return { from: agent, to: me ? { userId: me, name: '' } : null, ask: 'note' }
  }
  const raiser = raisedBy(annotation)
  const from = raiser ? { userId: raiser.userId, name: raiser.name ?? '' } : agent
  if (annotation.status === 'proposed') return { from: agent, to: null, ask: 'decide' }
  const holder = holderOf(annotation)
  const nameOf = (userId: string): string =>
    userId === annotation.assigneeUserId
      ? (annotation.assigneeName ?? '')
      : userId === raiser?.userId
        ? (raiser.name ?? '')
        : userId === annotation.doneBy
          ? (annotation.doneByName ?? '')
          : ''
  const to = holder ? { userId: holder, name: nameOf(holder) } : null
  if (annotation.sentAt) return { from: { userId: annotation.doneBy ?? null, name: annotation.doneByName ?? '' }, to, ask: 'confirm' }
  if (looksFixedOnPhoto(annotation)) return { from: agent, to, ask: 'confirm' }
  if (annotation.doneAt) return { from, to, ask: 'send' }
  return { from, to, ask: annotation.kind === 'question' ? 'answer' : 'fix' }
}

export function BallLine({ annotation, me }: { annotation: AnnotationView; me: Side }): JSX.Element | null {
  const ball = ballOfCard(annotation, me.userId)
  return <Arrival>{ball ? <BallLineView {...ball} me={me} /> : null}</Arrival>
}

export function BallLineView({ from, to, ask, me }: { from: Side; to: Side | null; ask: BallAsk; me: Side }): JSX.Element {
  const t = useTranslations(filesCopy)
  const side = (person: Side) => {
    const mine = person.userId !== null && person.userId === me.userId
    const name = mine ? t('review.ball.you') : person.name || t('review.someone')
    const face = (mine ? me.name : person.name) || name
    return (
      <span className="inline-flex min-w-0 items-center gap-1.5">
        {person.userId && !isAgentKind(person.userId) ? (
          <PersonAvatar person={{ userId: person.userId, name: face }} size="sm" className={THREAD_FACE} />
        ) : (
          <span className={cn('bg-desk text-foreground flex shrink-0 items-center justify-center rounded-full font-medium', THREAD_FACE)} aria-hidden>
            A
          </span>
        )}
        <span className="inline-block max-w-full min-w-0 truncate">{name}</span>
      </span>
    )
  }
  const keeps = to !== null && to.userId !== null && to.userId === from.userId
  return (
    <p className="text-foreground mt-2 flex min-w-0 items-center gap-1.5 text-xs font-medium" data-testid="thread-ball">
      {side(from)}
      {!keeps && <ArrowRight className="text-muted-foreground size-3 shrink-0" aria-label={t('review.ball.to')} />}
      {keeps ? null : to ? side(to) : <span className="text-muted-foreground">{ask === 'decide' ? t('review.ball.office') : t('review.ball.nobody')}</span>}
      <span className="text-muted-foreground font-normal">
        {' · '}
        {t(`review.ball.ask.${ask}`)}
      </span>
    </p>
  )
}
