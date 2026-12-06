'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { CircleHelp, TriangleAlert } from 'lucide-react'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { CommentPin } from '@/components/ui/comment-pin'
import { ToolbarIconButton } from '@/components/ui/floating-toolbar'
import { Kbd } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { isAgentKind } from '@/lib/agent-kind'
import type { AnnotationView } from '@/lib/annotations/types'
import type { ReviewRole } from '@/lib/drawing-reviews/roles'
import type { ReviewView } from '@/lib/drawing-reviews/wire'
import { PRODUCT_NAME } from '@/lib/brand'
import { markInk } from '../review-page-layer/page-marks'
import { HowReviewsWork } from './how-reviews-work'

const SEEN_STORAGE = 'review.keySeen'

export interface KeyPerson {
  userId: string
  name: string
  /** What they do in the review: their trade, else reviews, drafts, responds or follows. */
  does?: { label: string } | { role: ReviewRole } | null
}

type Round = Pick<ReviewView, 'id' | 'people'> | null

/** Whose pins can stand on this sheet: everyone in the review, else who raised a mark, in the order they first raised one. */
export function keyPeople(annotations: readonly Pick<AnnotationView, 'authorKind' | 'createdBy' | 'createdByName'>[], round: Round = null): KeyPerson[] {
  if (round && round.people.length > 0) {
    return round.people.map((person) => ({
      userId: person.personId,
      name: person.name,
      does: person.label ? { label: person.label } : { role: person.role },
    }))
  }
  const seen = new Map<string, KeyPerson>()
  for (const annotation of annotations) {
    if (isAgentKind(annotation.authorKind) || seen.has(annotation.createdBy)) continue
    seen.set(annotation.createdBy, { userId: annotation.createdBy, name: annotation.createdByName?.trim() || annotation.createdBy })
  }
  return [...seen.values()]
}

function firstVisit(key: string): boolean {
  try {
    if (window.localStorage.getItem(key)) return false
    window.localStorage.setItem(key, '1')
    return true
  } catch {
    return false
  }
}

/** The key opens by itself once, on a person's first visit to a review; the button or ? opens it again. */
export function useReviewKey(active: boolean, reviewId: string | null = null): { open: boolean; setOpen: (open: boolean) => void; toggle: () => void } {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (active && firstVisit(reviewId ? `${SEEN_STORAGE}.${reviewId}` : SEEN_STORAGE)) setOpen(true)
  }, [active, reviewId])
  return { open, setOpen, toggle: () => setOpen((shown) => !shown) }
}

const ROW = 'flex min-h-6 items-center gap-2.5'
const MARK = 'flex w-7 shrink-0 items-center justify-center'

export function ReviewKey({
  annotations,
  round = null,
  me = null,
  open,
  onOpenChange,
}: {
  annotations: readonly AnnotationView[]
  round?: Round
  me?: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [explained, setExplained] = useState(false)
  const people = useMemo(() => keyPeople(annotations, round), [annotations, round])
  const lead = people[0] ? markInk({ authorKind: 'person', createdBy: people[0].userId }) : undefined
  const does = (person: KeyPerson) =>
    person.does ? ('label' in person.does ? person.does.label : t(`review.key.does.${person.does.role}`)) : null
  const marks: Array<{ id: string; mark: JSX.Element }> = [
    { id: 'forYou', mark: <CommentPin as="span" color={lead} forYou /> },
    { id: 'others', mark: <CommentPin as="span" color={lead} /> },
    { id: 'found', mark: <CommentPin as="span" found forYou /> },
    { id: 'decided', mark: <CommentPin as="span" found /> },
    { id: 'outside', mark: <CommentPin as="span" color={lead} outside /> },
    { id: 'stack', mark: <span className="text-muted-foreground rounded-full border border-dashed px-1.5 text-[10px] font-medium leading-4">3×</span> },
    { id: 'closed', mark: <CommentPin as="span" color={lead} done /> },
    { id: 'look', mark: <TriangleAlert className="text-warning size-3.5" aria-hidden /> },
    {
      id: 'previous',
      mark: (
        <svg width="24" height="12" viewBox="0 0 24 12" aria-hidden className="text-muted-foreground">
          <path d="M1 6H23" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2.5" />
        </svg>
      ),
    },
  ]
  return (
    <>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <ToolbarIconButton aria-label={t('review.key.open')} aria-keyshortcuts="?" data-testid="review-key-open" aria-pressed={open}>
            <CircleHelp aria-hidden />
          </ToolbarIconButton>
        </PopoverTrigger>
        <PopoverContent side="top" align="end" sideOffset={10} className="w-80" data-testid="review-key">
          <h2 className="text-name mb-2">{t('review.key.title')}</h2>
          <section aria-label={t('review.key.people')} className="mb-3 border-b pb-3">
            <ul className="flex flex-col gap-1.5">
              {people.map((person) => (
                <li key={person.userId} className={ROW} data-testid="review-key-person">
                  <PersonAvatar person={person} size="xs" />
                  <span className={MARK}>
                    <CommentPin as="span" color={markInk({ authorKind: 'person', createdBy: person.userId })} forYou />
                  </span>
                  <span className="min-w-0 truncate text-sm">
                    <span className="text-name">{person.name}</span>
                    {does(person) && <span className="text-muted-foreground">{` · ${does(person)}`}</span>}
                    {person.userId === me && <span className="text-muted-foreground">{t('review.key.you')}</span>}
                  </span>
                </li>
              ))}
              <li className={ROW} data-testid="review-key-person">
                <span className="bg-desk text-foreground flex size-5 items-center justify-center rounded-full text-[9px] font-medium">A</span>
                <span className={MARK}>
                  <CommentPin as="span" found forYou />
                </span>
                <span className="min-w-0 truncate text-sm">
                  <span className="text-name">{PRODUCT_NAME}</span>
                  <span className="text-muted-foreground">{` · ${t('review.key.agent')}`}</span>
                </span>
              </li>
            </ul>
            <p className="text-meta text-muted-foreground mt-2">{t('review.key.colour')}</p>
          </section>
          <ul aria-label={t('review.key.marks')} className="flex flex-col gap-1.5">
            {marks.map(({ id, mark }) => (
              <li key={id} className={ROW}>
                <span className={MARK}>{mark}</span>
                <span className="text-sm">{t(`review.key.mark.${id}`, { product: PRODUCT_NAME })}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex items-center justify-between border-t pt-3">
            <button
              type="button"
              className="text-foreground touch-target text-sm font-medium underline-offset-2 hover:underline"
              onClick={() => setExplained(true)}
              data-attr="review-key-how"
              data-testid="review-key-how"
            >
              {t('review.key.how')}
            </button>
            <span className="text-meta text-muted-foreground">
              {t('review.key.again')} <Kbd className="ml-0.5">?</Kbd>
            </span>
          </div>
        </PopoverContent>
      </Popover>
      <HowReviewsWork open={explained} onOpenChange={setExplained} />
    </>
  )
}
