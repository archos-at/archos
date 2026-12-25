'use client'

import { useEffect, useState, type JSX } from 'react'
import { PersonInks } from '@/components/ui/person-inks'
import { AgentResponse } from '@/features/chat/components/AgentResponse'
import { useChatStore } from '@/features/chat/store'
import { DocumentView } from '@/features/documents/components/document-view/document-view'
import { useFilePreviewStore } from '@/features/documents/stores/file-preview-store'
import { I18nProvider } from '@/i18n'
import type { SheetRevisionsResponse } from '@/lib/documents/sheet-revisions-wire'
import { answerMessage, lookCard, lookItem } from '@/shared/cards/answer-places.fixtures'
import { DOORS, doorBox } from '../annotations/doors'
import { FILE, INKS, region } from '../annotations/fixtures'
import '../annotations/install-fakes'

const ANSWER = `Im Regelgeschoss passen drei Stellen nicht zum Fluchtweg.

- Die Tür zu Wohnen 2 :place[A]{name="Tür zu Wohnen 2"} schlägt in den Gang auf.
- Das Bad :place[B]{name="Bad"} hat kein Fenster und keinen Lüftungsschacht.
- Am Antritt der Stiege :place[C]{name="Antritt der Stiege"} fehlt die Laufbreite.

Am dringendsten ist die Tür :place[A]{name="Tür"}.

| Stelle | Folge |
|---|---|
| :place[B] | Lüftung nachweisen |
| :place[C] | Laufbreite eintragen |`

const [, livingDoor] = DOORS
const bath = region(334, 324, 446, 496)
const stairFoot = region(470, 110, 550, 136)

const CARDS = [
  lookCard(FILE.id, [
    lookItem({ origin: 'answer', letter: 'A', region: doorBox(livingDoor), where: 'oben Mitte' }),
    lookItem({ origin: 'answer', letter: 'B', region: [bath.x, bath.y, bath.w, bath.h], where: 'oben rechts' }),
    lookItem({ origin: 'answer', letter: 'C', region: [stairFoot.x, stairFoot.y, stairFoot.w, stairFoot.h], where: 'unten rechts' }),
  ]),
]
const MESSAGE = { ...answerMessage('dev-answer', CARDS, 'assistant', new Date()), content: ANSWER }

const DAY_MS = 86_400_000
const longAgo = new Date(Date.now() - DAY_MS).toISOString()
const ONE_REVISION: SheetRevisionsResponse = {
  documentId: FILE.id,
  revisions: [
    {
      versionId: 'v1',
      number: 1,
      current: true,
      titleBlock: { code: 'C', issuedOn: null },
      uploadedBy: 'u-1',
      uploadedByName: 'Miriam Hofer',
      uploadedAt: longAgo,
      currentFrom: longAgo,
      note: null,
      review: null,
      brought: { changes: 0, correctionsDone: 0 },
    },
  ],
  nextCursor: null,
}

class SilentEventSource extends EventTarget {
  readyState = 1
  close(): void {}
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __answerShim?: boolean; EventSource: unknown }
  if (!w.__answerShim) {
    w.__answerShim = true
    w.EventSource = SilentEventSource
    const before = window.fetch.bind(window)
    window.fetch = (input, init) =>
      String(input instanceof Request ? input.url : input).includes(`/api/documents/${FILE.id}/revisions`)
        ? Promise.resolve(Response.json(ONE_REVISION))
        : before(input, init)
  }
}

export default function AnswerOnPlanPreview(): JSX.Element {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    useFilePreviewStore.setState({ file: FILE, mode: 'expanded', hidden: false })
    useChatStore.setState({ currentConversation: { id: 'dev-conversation', messages: [MESSAGE] } as never })
    setReady(true)
  }, [])
  return (
    <I18nProvider initialLocale="de">
      <main className="bg-muted/40 grid h-dvh grid-rows-[minmax(0,1fr)] grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)] gap-4 p-4 phone:grid-cols-1 phone:grid-rows-[auto_minmax(0,1fr)]">
        <PersonInks inks={INKS} />
        <section className="max-h-full min-h-0 min-w-0 self-center overflow-y-auto" data-testid="answer-on-plan-chat">
          {ready && <AgentResponse content={ANSWER} messageId={MESSAGE.id} timestamp={MESSAGE.timestamp} cards={CARDS} conversationId="dev-conversation" />}
        </section>
        <div className="bg-popover text-popover-foreground min-h-0 overflow-hidden rounded-2xl border shadow-lg">
          {ready && (
            <DocumentView
              placement="page"
              file={FILE}
              projectId="proj-demo"
              projectName="Wohnbau Nord — Linz"
              canManage
              canCollaborate
              viewerUserId="u-1"
              onClose={() => {}}
            />
          )}
        </div>
      </main>
    </I18nProvider>
  )
}
