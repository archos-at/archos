'use client'

import { useEffect, useState } from 'react'
import { notFound } from 'next/navigation'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import {
  mapServerMessageToChatMessage,
  type ServerMessageInput,
} from '@/features/chat/lib/server-message-mapper'
import stairs from '@/test-utils/stored-answers/graz-stairs.json'
import uValue from '@/test-utils/stored-answers/wien-u-value.json'
import oib2 from '@/test-utils/stored-answers/oib-2-overview.json'

interface StoredTurn {
  label: string
  question: ServerMessageInput
  answer: ServerMessageInput
}

const CASES: Record<string, StoredTurn> = {
  stairs: { label: 'case=stairs', ...stairs },
  'u-value': { label: 'case=u-value', ...uValue },
  'oib-2': { label: 'case=oib-2', ...(oib2 as unknown as Omit<StoredTurn, 'label'>) },
}

const turnOf = (id: string, listed: { messages?: ServerMessageInput[] }): StoredTurn | null => {
  const messages = listed.messages ?? []
  const answerAt = messages.findLastIndex((message) => message.role === 'assistant')
  const question = messages.slice(0, answerAt).findLast((message) => message.role === 'user')
  return answerAt >= 0 && question ? { label: `id=${id}`, question, answer: messages[answerAt] } : null
}

export default function DerivationRecordsPreviewPage() {
  if (process.env.NODE_ENV !== 'development') {
    notFound()
  }
  const [turn, setTurn] = useState<StoredTurn | null>(null)
  const [liveAt, setLiveAt] = useState<string | null>(null)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    setLiveAt(params.get('live'))
    const id = params.get('id')
    if (!id || !/^s_[0-9a-f_]+$/.test(id)) {
      setTurn(CASES[params.get('case') ?? ''] ?? CASES.stairs)
      return
    }
    void fetch(`/dev-stored-answers/${id}.json`)
      .then((response) => response.json())
      .then((listed) => setTurn(turnOf(id, listed)))
  }, [])
  if (!turn) return null

  const answer = mapServerMessageToChatMessage(turn.answer)
  const question = mapServerMessageToChatMessage(turn.question)
  const stored = question?.thinkingSteps ?? []
  const cut = liveAt ? stored.findIndex((step) => step.id === liveAt) : -1
  const steps =
    cut < 0
      ? stored
      : stored.slice(0, cut + 1).map((step, i) => (i === cut ? { ...step, isComplete: false } : step))
  const live = cut >= 0

  return (
    <main className="bg-background min-h-dvh px-4 py-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="text-muted-foreground font-mono text-xs" data-testid="derivation-records-preview">
          /dev/derivation-records?{turn.label}
          {live ? `&live=${liveAt}: the turn as it streamed, up to that step` : ': a stored answer, read back'}
        </h1>
        <div className="w-[680px] max-w-full">
          {live ? (
            <ChatThinking steps={steps} isThinking defaultOpen userQuestion={turn.question.content} />
          ) : (
            <ChatThinking
              steps={steps}
              isThinking={false}
              defaultOpen
              userQuestion={turn.question.content}
              answerConfidence={answer?.answerConfidence}
              citations={answer?.citations}
              answerId={answer?.id}
              retrievalLedger={answer?.retrievalLedger}
            />
          )}
        </div>
      </div>
    </main>
  )
}
