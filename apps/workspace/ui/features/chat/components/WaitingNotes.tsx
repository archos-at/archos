'use client'

import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { CornerDownRight } from 'lucide-react'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { TextSwap } from '@/components/motion/text-swap'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import { steerStepId } from '@/lib/turns/turn-fold'
import { useConnectionRestoring } from '../connection-restoring'
import { runningTurnIn } from '../lib/turn-selectors'
import { waitingNotesOf, type WaitingNote, type WaitingNoteState } from '../lib/steer-notes'
import { useChatStore } from '../store'

const STATE_COPY: Readonly<Record<WaitingNoteState, string>> = {
  unsent: 'notes.unsent',
  'before-next-step': 'notes.beforeNextStep',
  'next-question': 'notes.nextQuestion',
}

const SAID_BY_PLACE: WaitingNoteState = 'before-next-step'

/** The open chat's notes that the running answer has not read yet. */
export const useWaitingNotes = (): WaitingNote[] => {
  const conversationId = useChatStore((state) => state.currentConversation?.id)
  const { steers, stepOrder, answering } = useChatStore(
    useShallow((state) => {
      const turn = runningTurnIn(state.turns ?? {}, conversationId)
      if (!turn?.steers) return { answering: false }
      return { steers: turn.steers, stepOrder: turn.stepOrder, answering: turn.text.trim() !== '' }
    })
  )
  const offline = useConnectionRestoring(conversationId)
  return useMemo(() => waitingNotesOf({ steers, stepOrder }, { answering, offline }), [steers, stepOrder, answering, offline])
}

/** Notes on their way into the running answer, above the field they were written in, until they are read or asked. */
export function WaitingNotes({ notes }: { notes: readonly WaitingNote[] }) {
  const t = useTranslations(chatCopy)
  return (
    <Arrival>
      {notes.length > 0 && (
        <ul className="mb-1.5 flex flex-col pl-0.5" aria-label={t('notes.waiting')} data-testid="waiting-notes">
          <PresentRows>
            {notes.map(({ id, text, state }, index) => (
              <li key={id} data-note-state={state} className="flex min-h-7 items-start gap-2 py-1 text-sm">
                <CornerDownRight className="text-muted-foreground mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col gap-x-3 @sm:flex-row @sm:items-baseline">
                  <span data-waiting-note={steerStepId(id)} className="min-w-0 flex-1 truncate" title={text}>
                    {text}
                  </span>
                  {notes[index - 1]?.state !== state && (
                    <span role="status" className={state === SAID_BY_PLACE ? 'sr-only' : 'text-muted-foreground shrink-0 text-xs leading-5'}>
                      <TextSwap>{t(STATE_COPY[state])}</TextSwap>
                    </span>
                  )}
                </span>
              </li>
            ))}
          </PresentRows>
        </ul>
      )}
    </Arrival>
  )
}
