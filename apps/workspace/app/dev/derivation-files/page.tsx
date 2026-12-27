'use client'

import { useEffect, useState } from 'react'
import { ChatThinking } from '@/features/chat/components/ChatThinking'
import { useChatStore } from '@/features/chat/store'
import type { StepDetailValue, StoredThinkingStep } from '@/lib/conversations/message-provenance'

const at = (second: number): string => new Date(Date.UTC(2026, 10, 18, 9, 0, second)).toISOString()

const step = (
  id: string,
  second: number,
  fields: Partial<StoredThinkingStep> & { detail?: Record<string, StepDetailValue> }
): StoredThinkingStep => ({
  id,
  userMessageId: 'msg-files',
  timestamp: at(second),
  isComplete: true,
  kind: 'status',
  ...fields,
})

const prepare = step('skill:xlsx', 0, {
  kind: 'skill',
  skill: 'xlsx',
  detail: { phase: 'loaded', hidden: false, title: 'Excel-Dateien' },
})

const execute = step('tool:exec', 1, { kind: 'tool', tool: 'execute' })

const fileRun = (
  id: string,
  second: number,
  key: string,
  values: Record<string, string>,
  detail: Record<string, StepDetailValue>,
  complete = true
): StoredThinkingStep =>
  step(`status:file-run:${id}`, second, {
    slot: `file-run:${id}`,
    isComplete: complete,
    turnEvent: { key, values },
    detail,
  })

const raumbuch = { file: 'Raumbuch.xlsx', format: 'xlsx' }

const inputs = { documents: ['Raumliste EG-2OG.xlsx'], document_ids: ['00000000-0000-4000-8000-0000000000a1'] }

const liveSteps: StoredThinkingStep[] = [
  prepare,
  execute,
  fileRun('a', 2, 'status.action.fileMake', raumbuch, { writes: ['Raumbuch.xlsx'], attempt: 1, status: 'error', ...inputs }),
  fileRun('b', 4, 'status.action.fileRetry', raumbuch, { writes: ['Raumbuch.xlsx'], attempt: 2, ...inputs }, false),
]

const settledSteps: StoredThinkingStep[] = [
  prepare,
  execute,
  fileRun('a', 2, 'status.action.fileMake', raumbuch, { writes: ['Raumbuch.xlsx'], attempt: 1, status: 'error', ...inputs }),
  fileRun('b', 4, 'status.action.fileRetry', raumbuch, {
    writes: ['Raumbuch.xlsx'],
    attempt: 2,
    status: 'ok',
    made: ['Raumbuch.xlsx'],
    elapsed_ms: 1800,
    ...inputs,
  }),
  fileRun('c', 6, 'status.action.fileCheck', raumbuch, { reads: ['Raumbuch.xlsx'], status: 'ok', result: '42' }),
  fileRun('d', 8, 'status.action.calculation', {}, { status: 'ok', result: '{"Nutzfläche m²": 92.87}', ...inputs }),
  fileRun('e', 9, 'status.action.fileEdit', { file: 'Baubeschreibung.docx', format: 'docx' }, {
    writes: ['Baubeschreibung.docx'],
    editing: ['Baubeschreibung.docx'],
    status: 'ok',
    changed: ['Baubeschreibung.docx'],
    elapsed_ms: 14200,
  }),
]

const failedSteps: StoredThinkingStep[] = [
  execute,
  fileRun('a', 2, 'status.action.fileMake', { file: 'Präsentation Bauherr.pptx', format: 'pptx' }, {
    writes: ['Präsentation Bauherr.pptx'],
    status: 'error',
  }),
  fileRun('b', 4, 'status.action.fileRetry', { file: 'Präsentation Bauherr.pptx', format: 'pptx' }, {
    writes: ['Präsentation Bauherr.pptx'],
    attempt: 2,
    status: 'timeout',
  }),
]

const action = (id: string, second: number, round: number, fields: StoredThinkingStep['action'], complete = true): StoredThinkingStep =>
  step(`action:${id}`, second, { kind: 'action', round, isComplete: complete, action: fields })

const DECK = 'oib-richtlinie-2-brandschutz.pptx'
const deck = { file: DECK, format: 'pptx' }

const deckSteps = (live: boolean): StoredThinkingStep[] => [
  action('law', 1, 1, {
    verb: 'law',
    status: 'ok',
    query: 'Wiener Bautechnikverordnung 2023',
    target: 'Wiener Bautechnikverordnung 2023',
    counts: { hits: 1 },
  }),
  action('search', 3, 2, {
    verb: 'search',
    status: 'ok',
    shelf: 'base',
    query:
      'OIB-Richtlinie 2 Brandschutz Ausgabe Mai 2023 Gebäudeklassen Feuerwiderstand Brandabschnitte Fluchtwege Feuerwehrzufahrt Tabelle 1a Tabelle 1b',
    counts: { hits: 25, documents: 8 },
  }),
  fileRun('x', 5, 'status.action.calculation', {}, { status: 'ok' }),
  fileRun('y', 7, 'status.action.fileMake', deck, { writes: [DECK], attempt: 1, status: 'ok', made: [DECK], elapsed_ms: 21000 }),
  action('sheet', 9, 3, { verb: 'look', status: 'ok', target: `/drafts/${DECK}`, pages: '1-8' }),
  action(
    'slide',
    11,
    4,
    { verb: 'look', status: live ? 'running' : 'ok', target: `/drafts/${DECK}`, pages: '6' },
    !live
  ),
]

const anyFile: StoredThinkingStep[] = [
  action('plan', 1, 1, { verb: 'measure', status: 'ok', target: 'Grundriss_EG.pdf', pages: '1' }),
  action('site', 2, 2, { verb: 'model', status: 'ok', query: 'dxf parcel 214', target: 'Lageplan.dxf' }),
  action('model', 3, 3, { verb: 'model', status: 'ok', query: 'find_elements', target: 'Haus_A.ifc', counts: { hits: 14 } }),
  action('report', 4, 4, { verb: 'look', status: 'ok', target: '/drafts/Baubeschreibung.docx', pages: '2' }),
  action('list', 5, 5, { verb: 'look', status: 'ok', target: '/drafts/Raumbuch.xlsx', pages: '1' }),
]

const VARIANTS: Record<string, { title: string; steps: StoredThinkingStep[]; live: boolean; restarted?: boolean }> = {
  deck: { title: 'a deck made and looked at', steps: deckSteps(false), live: false },
  'deck-live': { title: 'the deck, while a slide is looked at', steps: deckSteps(true), live: true },
  files: { title: 'every kind of file is named, made ones are shown', steps: anyFile, live: false },
  restarted: { title: 'a restart cut the work off', steps: deckSteps(false), live: false, restarted: true },
  live: { title: 'mid-run: the status line names the file, a retry continues the phase', steps: liveSteps, live: true },
  settled: { title: 'settled: one row per file or calculation', steps: settledSteps, live: false },
  failed: { title: 'settled: the last attempt failed, with a retry', steps: failedSteps, live: false },
}

export default function DerivationFilesPreviewPage() {
  const [variant, setVariant] = useState<string>('settled')
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    setVariant(params.get('variant') ?? 'settled')
    setOpen(params.get('open') === '1')
    const before = useChatStore.getState()
    useChatStore.setState({
      currentConversation: { id: 'preview', userId: 'preview', title: '', messages: [], createdAt: new Date(0), updatedAt: new Date(0) },
    })
    return () => {
      useChatStore.setState({ currentConversation: before.currentConversation, lastChatBySide: before.lastChatBySide })
    }
  }, [])
  const shown = VARIANTS[variant] ?? VARIANTS.settled

  return (
    <main className="bg-background min-h-dvh px-4 py-10">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8">
        <h1 className="text-muted-foreground font-mono text-xs" data-testid="derivation-files-preview">
          {`/dev/derivation-files?variant=${variant}${open ? '&open=1' : ''} — ${shown.title}`}
        </h1>
        <div className="w-[680px] max-w-full">
          <ChatThinking
            key={`${variant}:${open}`}
            steps={shown.steps}
            isThinking={shown.live}
            isInterrupted={shown.restarted}
            restarted={shown.restarted}
            onContinue={shown.restarted ? () => {} : undefined}
            userQuestion="Mach mir das Raumbuch als Excel"
            defaultOpen={open}
          />
        </div>
      </div>
    </main>
  )
}
