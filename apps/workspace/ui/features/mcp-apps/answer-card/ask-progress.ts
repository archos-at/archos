import { useEffect, useState } from 'react'
import type { App } from '@modelcontextprotocol/ext-apps/react-with-deps'
import { ANSWER_CARD_URI, APP_VIEWS } from '@/lib/agent-api/catalog/app-views'
import { PRODUCT_NAME } from '@/lib/brand'
import { askOfResult, isSettled, type CardAsk } from './ask-of-result'

export type HostApp = Pick<App, 'callServerTool' | 'updateModelContext' | 'openLink' | 'getHostCapabilities'>

const view = APP_VIEWS.find((entry) => entry.uri === ANSWER_CARD_URI)
export const ASK_READ_TOOL = view?.drawsResultOf.find((name) => name === 'agent-ask-get') ?? 'agent-ask-get'

export const POLL_WAIT_SECONDS = 25
export const MAX_POLLS = 120
export const MODEL_CONTEXT_MAX_CHARS = 6_000

export function settledContext(ask: CardAsk): string {
  if (ask.state === 'completed' && ask.answer) {
    const text = ask.answer.text.length > MODEL_CONTEXT_MAX_CHARS ? `${ask.answer.text.slice(0, MODEL_CONTEXT_MAX_CHARS)}…` : ask.answer.text
    return `${PRODUCT_NAME} answered ask ${ask.id}; the person reads it, with its sources, in the card. Do not restate it. The answer:\n\n${text}`
  }
  return `${PRODUCT_NAME}’s ask ${ask.id} ended ${ask.state}${ask.reason ? `: ${ask.reason}` : ''}.`
}

async function readAsk(app: HostApp, id: string): Promise<CardAsk | null> {
  const result = await app.callServerTool({ name: ASK_READ_TOOL, arguments: { params: { id }, query: { waitSeconds: POLL_WAIT_SECONDS } } })
  return askOfResult(result)
}

export type AskProgress = { ask: CardAsk | null; following: boolean }

type Polled = { readonly id: string; readonly ask: CardAsk; readonly done: boolean }

export function useAskProgress(app: HostApp, initial: CardAsk | null): AskProgress {
  const canFollow = !!app.getHostCapabilities()?.serverTools
  const [polled, setPolled] = useState<Polled | null>(null)

  useEffect(() => {
    if (!initial || isSettled(initial.state) || !canFollow) return
    let stopped = false
    const follow = async () => {
      let current: CardAsk = initial
      for (let poll = 0; poll < MAX_POLLS && !stopped && !isSettled(current.state); poll++) {
        const next = await readAsk(app, current.id).catch(() => null)
        if (!next || stopped) break
        current = next
        setPolled({ id: initial.id, ask: next, done: false })
      }
      if (stopped) return
      setPolled({ id: initial.id, ask: current, done: true })
      if (isSettled(current.state)) {
        await app.updateModelContext({ content: [{ type: 'text', text: settledContext(current) }] }).catch(() => undefined)
      }
    }
    void follow()
    return () => {
      stopped = true
    }
  }, [app, initial, canFollow])

  const mine = polled && initial && polled.id === initial.id ? polled : null
  const ask = mine?.ask ?? initial
  const following = !!ask && canFollow && !isSettled(ask.state) && !mine?.done
  return { ask, following }
}
