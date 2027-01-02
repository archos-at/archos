'use client'

import { Suspense, useEffect, useMemo, useState } from 'react'
import { notFound, useSearchParams } from 'next/navigation'
import { UserMessage } from '@/features/chat/components/UserMessage'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import { offerSubagentControls } from '@/features/chat/lib/subagent-controls'
import { SubagentStage } from '@/features/chat/subagent-stage'
import { I18nProvider } from '@/i18n'
import { foldScene } from '@/test-utils/work-list-scenes'
import { SUBAGENT_QUESTION, SUBAGENT_SCENE_MS, subagentCitations, subagentScene } from '@/test-utils/subagent-scene'

const TICK_MS = 100

export default function SubagentsPreviewPage() {
  if (process.env.NODE_ENV !== 'development') notFound()
  return (
    <I18nProvider initialLocale="de">
      <Suspense>
        <SubagentsPreview />
      </Suspense>
    </I18nProvider>
  )
}

/** Plays a turn that hands three parts to subagents. `?at=5000` stands still there, `?fails=1` lets one part fail. */
function SubagentsPreview() {
  const params = useSearchParams()
  const standsAt = params.get('at')
  const fails = params.has('fails')
  const [played, setPlayed] = useState(0)
  useEffect(() => {
    if (standsAt !== null) return
    const startedAt = Date.now()
    const id = setInterval(() => setPlayed(Date.now() - startedAt), TICK_MS)
    return () => clearInterval(id)
  }, [standsAt])

  useEffect(() => offerSubagentControls({ say: () => undefined, stop: () => undefined }), [])

  const until = standsAt === null ? played : Number(standsAt)
  const scene = subagentScene({ until, fails })
  const origin = useMemo(() => Date.now() - (standsAt === null ? 0 : Number(standsAt)), [standsAt])
  const count = scene.length
  const steps = useMemo(() => foldScene(subagentScene({ until, fails }), origin), [count, fails, origin]) // eslint-disable-line react-hooks/exhaustive-deps
  const live = until < SUBAGENT_SCENE_MS

  return (
    <main className="bg-background relative flex h-dvh flex-col">
      <SubagentStage>
      <div className="overflow-y-auto px-4 py-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-5" data-testid="subagents-preview">
        <UserMessage content={SUBAGENT_QUESTION} timestamp={new Date(origin)} />
        <ChatThinking
          steps={steps}
          isThinking={live}
          userQuestion={SUBAGENT_QUESTION}
          since={origin}
          citations={live ? undefined : subagentCitations()}
          answerConfidence={live ? undefined : 'high'}
          answerDurationMs={live ? undefined : SUBAGENT_SCENE_MS}
        />
      </div>
      </div>
      </SubagentStage>
    </main>
  )
}
