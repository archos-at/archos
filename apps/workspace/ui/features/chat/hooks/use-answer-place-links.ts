import { useCallback, useMemo, useState } from 'react'
import { toast } from 'sonner'
import type { AnswerPlaceLinks } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { AnswerCard } from '@/shared/cards/schemas'
import { answerLetters, type AnswerLetter } from '@/shared/cards/answer-places'
import { openAnswerPlace } from '@/features/documents/open-answer-place'
import type { PagePlace } from '@/features/knowledge/page-clip'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { useAnswerOnPlan } from '../answer-on-plan'

const fassungPlace = (letter: AnswerLetter): PagePlace => ({
  document: { id: letter.documentId, name: letter.documentName, shelf: 'stored' },
  page: letter.page,
  frame: 'page',
  region: letter.point ? null : [...letter.box],
  point: letter.point ? [...letter.point] : null,
  revisionId: letter.revisionId,
  label: letter.letter,
})

export interface AnswerPlaceLinksState {
  links: AnswerPlaceLinks | undefined
  /** A pressed letter's place on a Fassung the view does not show, for the dialog. */
  fassung: PagePlace | null
  closeFassung: () => void
}

export function useAnswerPlaceLinks({
  messageId,
  cards,
  projectId,
  settled,
}: {
  messageId: string | undefined
  cards: readonly (AnswerCard | undefined)[] | undefined
  projectId: string | null
  settled: boolean
}): AnswerPlaceLinksState {
  const t = useTranslations(chatCopy)
  const letters = useMemo(() => answerLetters(cards), [cards])
  const [fassung, setFassung] = useState<PagePlace | null>(null)
  const closeFassung = useCallback(() => setFassung(null), [])
  const pointed = useAnswerOnPlan((state) =>
    state.pointed?.from === 'plan' && state.pointed.messageId === messageId ? state.pointed : null
  )
  const links = useMemo(() => {
    if (!settled) return undefined
    const onFassung = (place: AnswerLetter) => {
      setFassung(fassungPlace(place))
      return true
    }
    const open = (id: string) => (letter: string) => {
      const place = letters.get(letter)
      if (!place) return
      void openAnswerPlace({ messageId: id, place, projectId }, { onFassung }).then((opened) => {
        if (!opened) toast.error(t('answerActions.placeNotOpened'))
      })
    }
    return {
      lit: pointed ? { letter: pointed.letter, key: pointed.key } : null,
      has: (letter: string) => letters.has(letter),
      open: messageId ? open(messageId) : undefined,
    }
  }, [settled, messageId, letters, pointed, projectId, t])
  return { links, fassung, closeFassung }
}
