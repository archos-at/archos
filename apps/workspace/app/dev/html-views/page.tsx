'use client'

import type { ReactNode } from 'react'
import { FileDraftCard } from '@/features/cards/components/FileDraftCard'
import { ViewDraftCard } from '@/features/cards/components/ViewDraftCard'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { HtmlView } from '@/features/html-views'
import { I18nProvider } from '@/i18n'
import type { HtmlViewAppearance } from '@/lib/html-views/protocol'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { AgentAuthoredMarkdown } from '@/shared/components/MarkdownRenderer/agent-authored-context'
import { CHAT_ANSWER, ROOM_SCHEDULE_VIEW } from './fixtures'

const FRAME = '/dev/html-views/frame'

function Panel({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-foreground text-sm font-semibold">{title}</h2>
      <p className="text-muted-foreground text-xs">{note}</p>
      {children}
    </section>
  )
}

function Column({ appearance }: { appearance: HtmlViewAppearance }) {
  return (
    <div
      className={`${appearance === 'dark' ? 'dark ' : ''}bg-background text-foreground flex w-[720px] max-w-full flex-col gap-8 p-8`}
      data-testid={`html-views-${appearance}`}
    >
      <Panel title="Ansicht im Chat" note="Eine Ansicht des Agenten steht ohne Dateirahmen in der Antwort; Vollbild und Quelltext erscheinen beim Überfahren.">
        <ViewDraftCard
          title="Raumprogramm Top 4"
          path="/drafts/raumprogramm-top-4.html"
          version={1}
          urls={{ view: `${FRAME}?fixture=rooms`, download: `${FRAME}?fixture=rooms&download=1`, rendition: FRAME }}
        />
      </Panel>
      <Panel title="Ansicht nach der Beschreibung" note="Von Hand nach der Werkzeugbeschreibung geschrieben: Reiter, ein SVG-Schema nur aus Theme-Variablen und eine Kit-Tabelle.">
        <ViewDraftCard
          title="Fluchtwege 2. OG"
          path="/drafts/fluchtwege-2-og.html"
          version={1}
          urls={{ view: `${FRAME}?fixture=routes`, download: `${FRAME}?fixture=routes&download=1`, rendition: FRAME }}
        />
      </Panel>
      <Panel title="HTML-Datei im Chat" note="Eine HTML-Datei, die der Agent als Datei geschrieben hat, bleibt eine Dateikarte mit Öffnen und Herunterladen.">
        <FileDraftCard
          title="Raumprogramm Top 4"
          path="/drafts/raumprogramm-top-4.html"
          bytes={ROOM_SCHEDULE_VIEW.length}
          version={1}
          cardKey={`document_draft-html-${appearance}`}
          urls={{ view: `${FRAME}?fixture=rooms`, download: `${FRAME}?fixture=rooms&download=1`, rendition: FRAME }}
        />
      </Panel>
      <Panel title="Abgelegte HTML-Datei" note="Fremdes HTML, etwa aus einer E-Mail: dargestellt, aber kein Skript der Datei läuft und nichts wird nachgeladen.">
        <div className="bg-sheet rounded-surface h-[320px] overflow-hidden shadow-md">
          <HtmlView
            title="angebot.html"
            source={{ src: `${FRAME}?fixture=mail` }}
            trust="foreign"
            layout="fill"
            appearance={appearance}
          />
        </div>
      </Panel>
      <Panel title="Codeblock in der Antwort" note="Ein html-Codeblock in der Antwort erscheint als Ansicht; den Quelltext zeigt ein kleines Symbol in der Ecke.">
        <AgentAuthoredMarkdown>
          <MarkdownRenderer content={CHAT_ANSWER} />
        </AgentAuthoredMarkdown>
      </Panel>
    </div>
  )
}

export default function HtmlViewsPreview() {
  useChatStore.setState({
    projectId: 'proj-demo',
    currentConversation: { id: 'conv-demo', messages: [] } as unknown as Conversation,
  })
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <main className="flex min-h-screen flex-wrap items-start" data-testid="html-views-preview">
        <Column appearance="light" />
        <Column appearance="dark" />
      </main>
    </I18nProvider>
  )
}
