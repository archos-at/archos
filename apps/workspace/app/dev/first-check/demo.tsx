'use client'

import { useEffect, useMemo, useState, type JSX } from 'react'
import { Button } from '@/components/ui/button'
import { CadClientProvider, type ChangeOnCard } from '@/features/cad'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { useChatStore } from '@/features/chat/store'
import { HtmlViewAskProvider } from '@/features/html-views/view-host'
import { I18nProvider } from '@/i18n'
import { getFileUploadConfigFromEnv } from '@/shared/config/file-upload'
import { AppConfigProvider } from '@/shared/context'
import { change, fakeCadClient, PROJECT_ID, SCENES } from '../_fixtures/cad'
import { proposalIdOf, transportFor } from '../_fixtures/cad-proposals'
import recorded from './recorded.json'

type Recorded = keyof typeof recorded
type Line = { from: 'architect' | 'agent'; text: string } | { card: Recorded }

interface Story {
  name: string
  asked: string
  said: string
  card: Recorded
  along?: Recorded
  note: string
}

const STORIES: Story[] = [
  {
    name: 'Big change',
    asked: 'Die Außenwände im EG werden jetzt auch AW 20 Stahlbeton + 20 Mineralwolle. Und nummerier gleich die Türen im EG neu, ab T-501, T-21 ist die erste.',
    said: 'Die Vorschau ist fertig, im Modell ist noch nichts geändert. Feuerwiderstand und Material/Schichten der 12 Wände ändern sich nicht mit dem Aufbau. Soll ich beides angleichen? Den REI-Wert bitte nur, wenn er für diese Wände nachgewiesen ist.',
    card: 'big',
    along: 'bigAlong',
    note: 'The list of materials would still say plaster and brick on concrete walls. Without the check, none of four trial agents noticed.',
  },
  {
    name: 'Wrong walls',
    asked: 'Im 2. OG reicht für die Zwischenwände auch IW 12 Ziegel, stell die 25er bitte um.',
    said: 'Ich habe die Umstellung als Vorschau vorbereitet. Bitte noch nicht anwenden, bevor das geklärt ist: Die drei sind als tragend eingetragen, alle anderen 24 Wände mit IW 12 Ziegel sind nichttragend.',
    card: 'small',
    along: 'smallAlong',
    note: 'Here the values may be right and the request wrong: these three walls carry load. The check says what does not fit, not which side is wrong.',
  },
  {
    name: 'All fits',
    asked: 'Im 2. OG die 25er Zwischenwände auf IW 12 Ziegel, nichttragend und EI 30.',
    said: 'Aufbau, Tragfunktion und Feuerwiderstand der drei Wände sind in der Vorschau.',
    card: 'smallAlong',
    note: 'Everything goes along, so the check stays silent.',
  },
  {
    name: 'It misses',
    asked: 'Im 2. OG die 25er Zwischenwände bitte auf IW 12cm HLZ.',
    said: 'Die Vorschau für die drei Wände ist fertig.',
    card: 'nobody',
    note: 'The same mistake as in “Wrong walls”, and the check says nothing: no other wall has this build-up yet, so there is nothing to compare with.',
  },
]

const cardOf = (name: Recorded, id: string): ChangeOnCard => {
  const { applied: _applied, ...told } = recorded[name] as unknown as Partial<ChangeOnCard> & { applied: unknown }
  return change('previewed', { ...told, id, cadProjectName: 'Wohnhaus Lindengasse' })
}

function Chat({ story }: { story: Story }): JSX.Element {
  const [lines, setLines] = useState<Line[]>([{ from: 'architect', text: story.asked }, { from: 'agent', text: story.said }, { card: story.card }])
  const { client, transport } = useMemo(() => {
    const changes = [story.card, story.along].flatMap((name) => (name ? [cardOf(name, name)] : []))
    return { client: fakeCadClient(SCENES.linked, changes), transport: transportFor(changes.map((one) => ({ change: one, decided: 'proposed' as const })), changes) }
  }, [story])
  useEffect(() => {
    useChatStore.setState({
      sendOrPrefill: (text: string) => {
        const { along } = story
        setLines((now) => [
          ...now.map((one): Line => ('card' in one ? { from: 'agent', text: 'Diese Vorschau wurde durch eine neuere ersetzt.' } : one)),
          { from: 'architect', text },
          ...(along ? ([{ card: along }] satisfies Line[]) : []),
        ])
      },
    } as never)
  }, [story])
  return (
    <CadClientProvider value={client}>
      <HtmlViewAskProvider value={() => true}>
        <ProposalTransportProvider value={transport}>
          <div className="flex min-w-0 flex-col gap-4">
            {lines.map((line, at) =>
              'card' in line ? (
                <OperationProposalReceipt
                  key={line.card}
                  proposalId={proposalIdOf({ id: line.card })}
                  title={recorded[line.card].title}
                  operation="cad-change-apply"
                  input={{ params: { id: PROJECT_ID, changeId: line.card } }}
                />
              ) : line.from === 'architect' ? (
                <p key={at} className="bg-muted ml-auto max-w-[85%] rounded-2xl px-4 py-2.5 text-sm">{line.text}</p>
              ) : (
                <p key={at} className="text-sm">{line.text}</p>
              )
            )}
          </div>
        </ProposalTransportProvider>
      </HtmlViewAskProvider>
    </CadClientProvider>
  )
}

export function FirstCheckDemo(): JSX.Element {
  const [at, setAt] = useState(0)
  const [round, setRound] = useState(0)
  const story = STORIES[at]
  return (
    <AppConfigProvider config={{ authRequired: false, fileUpload: getFileUploadConfigFromEnv() }}>
      <I18nProvider initialLocale="de">
      <div className="flex min-w-0 flex-col gap-4">
        <div role="group" aria-label="Situation" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STORIES.map(({ name }, index) => (
            <Button key={name} type="button" data-testid="situation" variant={index === at ? 'default' : 'secondary'} className="h-11" aria-pressed={index === at} onClick={() => { setAt(index); setRound(round + 1) }}>
              {name}
            </Button>
          ))}
        </div>
        <p className="min-h-10 text-sm" data-testid="note">{story.note}</p>
        <div className="bg-background border-border min-w-0 rounded-2xl border p-3 sm:p-5">
          <Chat key={round} story={story} />
        </div>
        <Button type="button" data-testid="again" variant="ghost" className="h-11 self-start" onClick={() => setRound(round + 1)}>Start this one again</Button>
      </div>
    </I18nProvider>
    </AppConfigProvider>
  )
}
