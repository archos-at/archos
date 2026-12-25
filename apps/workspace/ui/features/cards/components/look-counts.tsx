'use client'

import { useMemo, type JSX } from 'react'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { PlaceCapsule } from '@/shared/components/MarkdownRenderer/answer-atoms'
import { useAnswerData } from '@/shared/components/MarkdownRenderer/answer-block-context'
import { answerCounts, type AnswerCount } from '@/shared/cards/answer-places'
import type { AnswerCard } from '@/shared/cards/schemas'

type LookCardData = Extract<AnswerCard, { type: 'look' }>

export function LookCounts({ document, counts }: Pick<LookCardData, 'document' | 'counts'>): JSX.Element | null {
  const found = useMemo(() => answerCounts([{ type: 'look', document, counts }]), [document, counts])
  if (found.length === 0) return null
  return (
    <ul className="flex flex-col gap-2.5 pointer-coarse:gap-5">
      {found.map((count) => (
        <li key={count.every.letter} className="flex flex-wrap items-center gap-x-2 gap-y-2.5 text-sm pointer-coarse:gap-y-5">
          <CountCapsules {...count} />
        </li>
      ))}
    </ul>
  )
}

const FINGER_HIGH = 'relative pointer-coarse:after:absolute pointer-coarse:after:-inset-x-1 pointer-coarse:after:-inset-y-2'

function CountCapsules({ what, total, every, toCheck }: AnswerCount): JSX.Element {
  const t = useTranslations(chatCopy)
  const { places } = useAnswerData()
  const { open, close, hover, held, shown } = places ?? {}
  const all = every.letter
  const name = what ?? t('cards.look.countedUnnamed')
  const checking = toCheck.findIndex(({ letter }) => letter === held)
  const showsCount = held === all || (checking < 0 && Boolean(held?.startsWith(`${all}:`)))
  const next = toCheck[checking + 1]
  const press = (go: AnswerCount['every'] | undefined) => (opener: HTMLElement) => (go ? open?.(go.letter, opener) : close?.())
  const leave = close && held ? close : undefined
  const checkWords = checking < 0 || toCheck.length === 1 ? t('cards.look.toCheck', { count: toCheck.length }) : t('cards.look.toCheckAt', { position: checking + 1, of: toCheck.length })
  if (!open) return <>{[total > 0 && `${total} × ${name}`, toCheck.length > 0 && checkWords].filter(Boolean).join(', ')}</>
  return (
    <>
      {total > 0 && (
        <PlaceCapsule
          mark={total}
          name={name}
          label={t('cards.look.countedAll', { what: name, total })}
          onPlan={showsCount}
          lookedAt={shown === all && !showsCount}
          pressed={showsCount}
          onHover={(over) => hover?.(all, over)}
          onPress={press(held === all ? undefined : every)}
          onLeave={leave}
          className={FINGER_HIGH}
          data-testid="answer-count"
          data-attr="answer-count"
        />
      )}
      {toCheck.length > 0 && (
        <PlaceCapsule
          mark="?"
          name={checkWords}
          label={t('cards.look.toCheckAll', { what: name, count: toCheck.length })}
          onPlan={checking >= 0}
          lookedAt={checking < 0 && toCheck.some(({ letter }) => letter === shown)}
          pressed={checking >= 0}
          onHover={(over) => hover?.(toCheck[Math.max(checking, 0)].letter, over)}
          onPress={press(next)}
          onLeave={leave}
          className={FINGER_HIGH}
          data-testid="answer-count-check"
          data-attr="answer-count-check"
        />
      )}
    </>
  )
}
