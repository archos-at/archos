'use client'

import { useState, type FC } from 'react'
import { ChevronDown } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { PRESSABLE } from '@/components/ui/press'
import { SectionLabel } from '@/components/ui/section-label'
import { LookCounts } from './look-counts'
import { PagePlaceButton } from '@/features/knowledge/components/page-place-button'
import type { PagePlace } from '@/features/knowledge/lib/page-place'
import { useTranslations, type Translator } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { cn } from '@/lib/utils'
import { Quote } from '@/components/ui/quote'
import { PlaceLetterMark } from '@/shared/components/MarkdownRenderer/answer-atoms'
import type { AnswerCard } from '@/shared/cards/schemas'
import { EVIDENCE_INK, lookItemShown as shown, shownSpotLetters } from '@/shared/cards/look'

type LookCardData = Extract<AnswerCard, { type: 'look' }>
type LookItem = LookCardData['items'][number]

interface LookCardProps {
  document: LookCardData['document']
  items: LookCardData['items']
  counts?: LookCardData['counts']
}

const THUMBNAIL_MAX_HEIGHT = 180

export const lookItemPlace = (document: LookCardData['document'], item: LookItem, shownLetter: string | null = null): PagePlace => ({
  document: { id: document.id ?? null, name: document.name, shelf: document.shelf ?? 'stored' },
  page: item.page,
  frame: item.frame ?? 'page',
  region: item.region ?? null,
  point: item.point ?? null,
  imageIndex: item.image_index ?? null,
  revisionId: item.revision_id ?? null,
  label: item.origin === 'answer' ? (item.letter ?? null) : item.origin === 'reference' ? (shownLetter ?? item.label ?? null) : null,
})

const placeWords = (t: Translator, item: LookItem): string | null => {
  if (item.frame === 'image' && item.image_index != null) return t('cards.look.embeddedImage', { index: item.image_index + 1 })
  return item.where ?? (item.scope === 'overview' ? t('cards.look.wholePage') : null)
}

const hasExplanation = (item: LookItem): boolean => !shown(item.origin) && Boolean(item.question || item.reading)

const addressLine = (t: Translator, item: LookItem): string => {
  const place = placeWords(t, item)
  const page = t(shown(item.origin) ? 'cards.look.shown' : 'cards.look.looked', { page: item.page })
  return place ? `${page} · ${place}` : page
}

export const LookCard: FC<LookCardProps> = ({ document, items, counts }) => {
  const t = useTranslations(chatCopy)
  const [open, setOpen] = useState(false)
  const explained = items.filter(hasExplanation)
  const hasReading = explained.some((item) => item.reading)
  const shownLetters = shownSpotLetters(items)

  return (
    <section data-testid="look-card" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <SectionLabel>{t(items.length > 0 ? 'cards.look.eyebrow' : 'cards.look.counted')}</SectionLabel>
        <p className="card-title text-foreground break-all">{document.name}</p>
      </div>
      <LookCounts document={document} counts={counts ?? null} />
      <ul className={cn('grid grid-cols-1 empty:hidden gap-3', items.length > 1 && 'sm:grid-cols-2')}>
        {items.map((item, index) => {
          const reference = item.origin === 'reference'
          const letter = item.letter ?? shownLetters[index]
          return (
            <li key={index} data-testid="look-item" data-origin={item.origin ?? 'look'} className="min-w-0">
              <PagePlaceButton
                place={lookItemPlace(document, item, shownLetters[index])}
                color={EVIDENCE_INK}
                label={t('cards.look.open', { document: document.name, page: item.page })}
                thumbnailMaxHeight={THUMBNAIL_MAX_HEIGHT}
                className="w-full"
              >
                <span className="card-caption flex items-start gap-1.5 px-0.5">
                  {letter && <PlaceLetterMark letter={letter} className="mx-0" />}
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-muted-foreground">{addressLine(t, item)}</span>
                    {reference && item.label && <span className="text-foreground">{item.label}</span>}
                  </span>
                </span>
              </PagePlaceButton>
            </li>
          )
        })}
      </ul>
      {explained.length > 0 && (
        <Collapsible open={open} onOpenChange={setOpen}>
          <CollapsibleTrigger asChild>
            <button
              type="button"
              data-testid="look-explanation-trigger"
              className={cn(
                'card-caption text-muted-foreground hover:text-foreground touch-target flex origin-left items-center gap-1 rounded-control',
                PRESSABLE,
                FOCUS_RING
              )}
            >
              {t('cards.look.explanation')}
              <ChevronDown
                className={cn(
                  'size-3.5 shrink-0 transition-transform duration-quick ease-out motion-reduce:transition-none',
                  open && 'rotate-180'
                )}
                aria-hidden
              />
            </button>
          </CollapsibleTrigger>
          <CollapsibleContent data-testid="look-explanation" className="duration-base ease-out">
            <ul className="card-caption flex flex-col gap-2 pt-2">
              {explained.map((item, index) => (
                <li key={index} className="flex flex-col gap-0.5">
                  {/* With one place the thumbnail above is the address; with more, each line says which. */}
                  {items.length > 1 && <span className="text-muted-foreground">{addressLine(t, item)}</span>}
                  {item.question && <span className="text-foreground">{item.question}</span>}
                  {item.reading && (
                    <Quote
                      as="span"
                      data-testid="look-reading"
                      title={t('cards.look.readingNote')}
                      className="text-foreground"
                    >
                      {t('cards.look.reading', { reading: item.reading })}
                    </Quote>
                  )}
                </li>
              ))}
            </ul>
            {hasReading && (
              <p data-testid="look-reading-note" className="card-caption text-muted-foreground pt-2">
                {t('cards.look.readingNote')}
              </p>
            )}
          </CollapsibleContent>
        </Collapsible>
      )}
    </section>
  )
}
