'use client'

import { useEffect, useState, type ReactNode } from 'react'
import type { PluggableList } from 'unified'
import { FileDraftCard } from '@/features/cards/components/FileDraftCard'
import { ViewDraftCard } from '@/features/cards/components/ViewDraftCard'
import { useChatStore } from '@/features/chat/store'
import type { Conversation } from '@/features/chat/types'
import { HtmlView } from '@/features/html-views'
import { I18nProvider } from '@/i18n'
import type { HtmlViewAppearance } from '@/lib/html-views/protocol'
import { MarkdownRenderer } from '@/shared/components/MarkdownRenderer'
import { AgentAuthoredMarkdown } from '@/shared/components/MarkdownRenderer/agent-authored-context'
import { MarkdownSlotProvider } from '@/shared/components/MarkdownRenderer/slot-context'
import { remarkCardMarkers, unplacedCardIndices } from '@/features/cards/card-markers'
import { AskPreview } from './ask-preview'
import { CHAT_ANSWER, PLACED_VIEWS_ANSWER, ROOM_PROGRAMME_VIEW } from './fixtures'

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

const PLACED_VIEWS = [
  { title: 'Brandabschnittsflächen je Geschoss', path: '/drafts/brandabschnitte.html', fixture: 'areas' },
  { title: 'Fluchtwege 2. OG', path: '/drafts/fluchtwege-2-og.html', fixture: 'routes' },
  { title: 'Raumprogramm Top 4', path: '/drafts/raumprogramm-top-4.html', fixture: 'rooms' },
] as const

const placedView = (index: number): ReactNode => {
  const view = PLACED_VIEWS[index]
  if (!view) return null
  const src = `${FRAME}?fixture=${view.fixture}`
  return (
    <ViewDraftCard
      title={view.title}
      path={view.path}
      version={1}
      urls={{ view: src, download: `${src}&download=1`, rendition: FRAME }}
    />
  )
}

const PLACED_PLUGINS: PluggableList = [[remarkCardMarkers, { count: PLACED_VIEWS.length }]]

function PlacedViewsAnswer() {
  return (
    <div className="flex flex-col gap-3" data-testid="placed-views-answer">
      <MarkdownSlotProvider render={placedView}>
        <MarkdownRenderer content={PLACED_VIEWS_ANSWER} remarkPlugins={PLACED_PLUGINS} />
      </MarkdownSlotProvider>
      {unplacedCardIndices(PLACED_VIEWS_ANSWER, PLACED_VIEWS.length).map((index) => (
        <div key={index}>{placedView(index)}</div>
      ))}
    </div>
  )
}

function Column({ appearance, withComposer }: { appearance: HtmlViewAppearance; withComposer: boolean }) {
  return (
    <div
      className={`${appearance === 'dark' ? 'dark ' : ''}bg-background text-foreground flex w-[720px] max-w-full flex-col gap-8 p-8`}
      data-testid={`html-views-${appearance}`}
    >
      <Panel title="Ansicht schlägt eine Frage vor" note={withComposer ? 'Ein Klick auf die Frage legt sie ins Eingabefeld, gesendet wird sie erst von der Person; Vollbild öffnet die Ansicht groß. Das Eingabefeld steht in einer Spalte, ?composer=dark wählt die dunkle.' : 'Das Eingabefeld für diese Ansicht steht in der anderen Spalte (?composer=light oder dark).'}>
        {withComposer ? <AskPreview conversationId="conv-demo" frame={FRAME} /> : null}
      </Panel>
      <Panel title="Ansichten in der Antwort platziert" note="Die Antwort setzt zwei Ansichten mit ihrer Marke zwischen die Absätze, je mit einem Satz davor und der Aussage danach; die dritte ist nicht platziert und steht nach der Antwort.">
        <PlacedViewsAnswer />
      </Panel>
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
          bytes={ROOM_PROGRAMME_VIEW.length}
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
  const [composerIn, setComposerIn] = useState<HtmlViewAppearance>('light')
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('composer') === 'dark') setComposerIn('dark')
  }, [])
  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <main className="flex min-h-screen flex-wrap items-start" data-testid="html-views-preview">
        <Column appearance="light" withComposer={composerIn === 'light'} />
        <Column appearance="dark" withComposer={composerIn === 'dark'} />
      </main>
    </I18nProvider>
  )
}
