import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { AnswerPlaceLinks } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { AnswerCard } from '@/shared/cards/schemas'
import { answerCounts, answerLetters, type AnswerLetter } from '@/shared/cards/answer-places'
import { shownDocument } from '@/features/documents/lib/open-subject-file'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { openAnswerPlace } from '@/features/documents/open-answer-place'
import type { PagePlace } from '@/features/knowledge/page-clip'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { hoverAnswerPlace, leaveAnswerPlace, returnFromAnswerPlace, useAnswerOnPlan } from '../answer-on-plan'

const pagePlaceOf = (letter: AnswerLetter): PagePlace => ({
  document: { id: letter.documentId, name: letter.documentName, shelf: 'stored' },
  page: letter.page,
  frame: 'page',
  region: letter.point ? null : [...letter.box],
  point: letter.point ? [...letter.point] : null,
  revisionId: letter.revisionId,
  label: letter.letter.length === 1 ? letter.letter : null,
})

interface RevisionShown {
  place: PagePlace
  opener: HTMLElement
}

export interface AnswerPlaceLinksState {
  links: AnswerPlaceLinks | undefined
  /** A pressed letter's place on a Fassung the view does not draw it on, for the dialog. */
  revision: RevisionShown | null
  closeRevisionPlace: () => void
}

export function useAnswerPlaceLinks({
  messageId,
  answeredAt,
  cards,
  projectId,
  settled,
}: {
  messageId: string | undefined
  answeredAt: Date | undefined
  cards: readonly (AnswerCard | undefined)[] | undefined
  projectId: string | null
  settled: boolean
}): AnswerPlaceLinksState {
  const t = useTranslations(chatCopy)
  const letters = useMemo(() => {
    const counted = answerCounts(cards).flatMap(({ every, toCheck }) => [every, ...toCheck])
    return new Map([...answerLetters(cards), ...counted.map((place) => [place.letter, place] as const)])
  }, [cards])
  const [revision, setRevision] = useState<RevisionShown | null>(null)
  const closeRevisionPlace = useCallback(() => setRevision(null), [])
  const pointed = useAnswerOnPlan((state) =>
    state.pointed?.from === 'plan' && state.pointed.messageId === messageId ? state.pointed : null
  )
  const shown = useAnswerOnPlan((state) => [state.hovered, state.pointed].find((place) => place?.messageId === messageId)?.letter ?? null)
  const held = useAnswerOnPlan(({ pointed: at }) => (at?.messageId === messageId ? (at?.letter ?? null) : null))
  const openDocument = useFilePreviewStore(shownDocument)
  const links = useMemo(() => {
    if (!settled) return undefined
    const open = (id: string, at: Date) => (letter: string, opener: HTMLElement) => {
      const place = letters.get(letter)
      if (!place) return
      const onOtherRevision = (other: AnswerLetter) => setRevision({ place: pagePlaceOf(other), opener })
      void openAnswerPlace({ messageId: id, answeredAt: at, place, projectId }, { onOtherRevision }).then((notShown) => {
        if (notShown === 'notOpened') toast.error(t('answerActions.placeNotOpened'))
        if (notShown === 'revisionUnknown') toast.info(t('answerActions.placeRevisionUnknown'))
      })
    }
    return {
      lit: pointed ? { letter: pointed.letter, key: pointed.key } : null,
      shown,
      held: held !== null && letters.get(held)?.documentId === openDocument ? held : null,
      close: returnFromAnswerPlace,
      has: (letter: string) => letters.has(letter),
      hover: messageId ? (letter: string, over: boolean) => (over ? hoverAnswerPlace : leaveAnswerPlace)(messageId, letter) : undefined,
      open: messageId && answeredAt ? open(messageId, answeredAt) : undefined,
    }
  }, [settled, messageId, answeredAt, letters, pointed, shown, held, openDocument, projectId, t])
  return { links, revision, closeRevisionPlace }
}
