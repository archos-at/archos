'use client'

import { useRef } from 'react'
import { AnimatePresence } from '@/components/motion'
import { useFlightFrom } from '@/components/motion/flight'
import { HeightArrival } from '@/components/motion/height-arrival'
import { useTranslations } from '@/i18n'
import { chatCopy } from '@/i18n/namespaces/chat'
import type { SteerNote } from '../lib/steer-notes'

function NoteBubble({ id, text }: { id: string; text: string }) {
  const bubble = useRef<HTMLParagraphElement>(null)
  useFlightFrom(bubble, `[data-waiting-note="${CSS.escape(id)}"]`)
  return (
    <p
      ref={bubble}
      className="bg-card text-default rounded-bubble w-fit max-w-[min(400px,100%)] rounded-tr-[4px] px-[14px] py-2 text-sm leading-[1.55] break-words whitespace-pre-line shadow-xs"
    >
      {text}
    </p>
  )
}

/** What was added to a question while its answer was being worked out: part of the question, so it stands under it. */
export function SteerNotes({ notes, onTake }: { notes: readonly SteerNote[]; onTake?: (text: string) => void }) {
  const t = useTranslations(chatCopy)
  return (
    <div className="-mt-4 flex flex-col">
      <AnimatePresence initial={false}>
        {notes.map(({ id, text, read }, index) => (
          <HeightArrival key={id} testId="steer-note">
            <div className="flex flex-col items-end pt-2 pb-px">
              <NoteBubble id={id} text={text} />
              {(!read || !notes[index + 1]?.read) && (
              <span className={read ? 'sr-only' : 'text-subtle mt-1 mr-[14px] flex items-center gap-2 text-xs'}>
                {t(read ? 'notes.read' : 'notes.unread')}
                {!read && onTake && (
                  <button
                    type="button"
                    data-attr="chat-note-take"
                    onClick={() => onTake(text)}
                    className="text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 touch-target rounded-sm font-medium underline-offset-2 hover:underline focus-visible:ring-2"
                  >
                    {t('notes.take')}
                  </button>
                )}
              </span>
              )}
            </div>
          </HeightArrival>
        ))}
      </AnimatePresence>
    </div>
  )
}
