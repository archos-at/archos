'use client'

import { useState, type JSX } from 'react'
import { notFound } from 'next/navigation'
import { ArrowUp, AtSign, Mic, Paperclip } from 'lucide-react'

import { EffortDial } from '@/features/chat/components/effort-dial'
import { TemporaryChatToggleView } from '@/features/chat/conversation-privacy'
import { AddresseeIndicator, type AddresseeIndicatorProps } from '@/features/collaboration/components/AddresseeIndicator'
import {
  COMPOSER_ACTIONS,
  COMPOSER_ROW,
  EFFORT_IN_ROW,
} from '@/features/layout/components/input-area/composer-helpers'
import { CHAT_COLUMN, THREAD_GUTTER } from '@/components/ui/thread-column'
import { cn } from '@/lib/utils'
import type { DraftMention } from '@/lib/mentions/mention-text'
import { I18nProvider, useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import { PRODUCT_NAME } from '@/lib/brand'
import { SectionLabel } from '@/components/ui/section-label'

const ANNA: DraftMention = { targetId: 'user_anna', display: 'Anna Berger' }
const TOBIAS: DraftMention = { targetId: 'user_tobias', display: 'Tobias Kern' }
const TO_AGENT: AddresseeIndicatorProps['addressee'] = { mode: 'agent', humans: [], agentTagged: false }

function MockComposer({
  text,
  children,
  hint,
  touch = false,
  effortInMenu = false,
}: {
  text: string
  children: React.ReactNode
  hint?: { icon: 'at' | 'agent'; body: string }
  touch?: boolean
  effortInMenu?: boolean
}): JSX.Element {
  const [temporary, setTemporary] = useState(false)
  const square = cn(
    'text-subtle inline-flex items-center justify-center',
    touch ? 'size-11' : 'size-[34px] pointer-coarse:size-11'
  )
  return (
    <div className="@container bg-card relative flex flex-col rounded-xl px-3 py-2.5 shadow-sm @min-[40rem]/chat:px-4">
      <p className="min-h-[40px] px-1.5 py-1 text-[14.5px] leading-[1.5] text-foreground">{text}</p>

      <div className={COMPOSER_ROW}>
        <div className="contents">
          <span className={COMPOSER_ACTIONS}>
            <TemporaryChatToggleView
              pressed={temporary}
              onPressedChange={setTemporary}
              className={touch ? 'h-11 min-w-11 [--temporary-box:2.75rem]' : undefined}
            />
            {!effortInMenu && <EffortDial conversationId={null} className={EFFORT_IN_ROW} />}
            <span className={square}>
              <Paperclip className="size-4" aria-hidden />
            </span>
            <span className={square}>
              <Mic className="size-4" aria-hidden />
            </span>
            <span
              className={cn(
                'bg-primary text-primary-foreground inline-flex shrink-0 items-center justify-center rounded-lg shadow-md',
                touch ? 'size-11' : 'size-9 pointer-coarse:size-11'
              )}
            >
              <ArrowUp className="size-4" aria-hidden />
            </span>
          </span>
        </div>

        {children}
      </div>

      {hint && (
        <p className="text-muted-foreground mt-2 flex items-start gap-1.5 text-xs leading-relaxed">
          {/* Only the `@` hint carries a glyph. The agent hint's spark went with
              the rest of the composer's AI marks — see `InputArea`. */}
          {hint.icon === 'at' && (
            <AtSign className="mt-0.5 size-3 shrink-0 opacity-70" aria-hidden />
          )}
          <span>{hint.body}</span>
        </p>
      )}
    </div>
  )
}

const ChatColumn = ({
  width,
  testId,
  children,
}: {
  width: number
  testId: string
  children: React.ReactNode
}): JSX.Element => (
  <div className={CHAT_COLUMN} style={{ width }} data-testid={testId}>
    <div className={THREAD_GUTTER}>{children}</div>
  </div>
)

const Eyebrow = ({ children }: { children: React.ReactNode }): JSX.Element => (
  <SectionLabel as="h2">
    {children}
  </SectionLabel>
)

function Previews(): JSX.Element {
  const t = useTranslations(collaborationCopy)

  return (
    <>
      <section className="space-y-3">
        <Eyebrow>Standard — der Chat fragt {PRODUCT_NAME}, ohne es zu sagen</Eyebrow>
        {/* `onMentionSomeone` is passed because the real composer passes it, and
            without it this preview quietly captured a state the product never
            shows: the affordance renders only when a handler exists, so every
            screenshot taken here was evidence for a variant nobody sees. */}
        <MockComposer text="Gilt die 40-m-Grenze auch für das nördliche Treppenhaus?">
          <AddresseeIndicator
            addressee={TO_AGENT}
            onMentionSomeone={() => undefined}
          />
        </MockComposer>
      </section>

      <section className="space-y-3">
        <Eyebrow>Eine Person erwähnt — {PRODUCT_NAME} hält sich zurück</Eyebrow>
        <MockComposer
          text="@Anna Berger stimmt das für den Bestand?"
          hint={{
            icon: 'at',
            body: t('mentions.composerHint', { name: ANNA.display }),
          }}
        >
          <AddresseeIndicator addressee={{ mode: 'people', humans: [ANNA], agentTagged: false }} />
        </MockComposer>
      </section>

      <section className="space-y-3">
        <Eyebrow>Zwei Personen erwähnt</Eyebrow>
        <MockComposer
          text="@Anna Berger @Tobias Kern könnt ihr den Bestandsplan bestätigen?"
          hint={{
            icon: 'at',
            body: t('mentions.composerHintMany', {
              names: `${ANNA.display}, ${TOBIAS.display}`,
            }),
          }}
        >
          <AddresseeIndicator addressee={{ mode: 'people', humans: [ANNA, TOBIAS], agentTagged: false }} />
        </MockComposer>
      </section>

      <section className="space-y-3">
        <Eyebrow>Der Chat wartet auf eine Person — eine Nachricht ist eine Anmerkung</Eyebrow>
        <MockComposer
          text="Danke, lass dir Zeit."
          hint={{ icon: 'agent', body: t('mentions.addressee.agentHint') }}
        >
          <AddresseeIndicator addressee={{ mode: 'thread', humans: [], agentTagged: false }} />
        </MockComposer>
      </section>

      <section className="space-y-3">
        <Eyebrow>Person und {PRODUCT_NAME} erwähnt — beide werden adressiert</Eyebrow>
        <MockComposer text={"@Anna Berger @" + PRODUCT_NAME + " bitte gemeinsam prüfen."}>
          <AddresseeIndicator addressee={{ mode: 'people', humans: [ANNA], agentTagged: true }} />
        </MockComposer>
      </section>

      <section className="space-y-3">
        <Eyebrow>Chat columns of 280, 301 and 320 px, as beside a document on a tablet</Eyebrow>
        {[280, 301, 320].map((width) => (
          <ChatColumn key={width} width={width} testId={`composer-column-${width}`}>
            <MockComposer text="Gilt die 40-m-Grenze auch für das nördliche Treppenhaus?">
              <AddresseeIndicator addressee={TO_AGENT} onMentionSomeone={() => undefined} />
            </MockComposer>
          </ChatColumn>
        ))}
      </section>

      <section className="space-y-3">
        <Eyebrow>Touch, a chat column of 301 px (245 px inside the card, under 18.5rem): „Aufwand“ is the last entry of the paperclip’s menu</Eyebrow>
        <ChatColumn width={301} testId="composer-column-301-touch">
          <MockComposer text="Gilt die 40-m-Grenze auch für das nördliche Treppenhaus?" touch effortInMenu>
            <AddresseeIndicator addressee={TO_AGENT} onMentionSomeone={() => undefined} />
          </MockComposer>
        </ChatColumn>
      </section>

      <section className="space-y-3">
        <Eyebrow>Touch, a chat column of 440 px (24rem inside the card, the narrowest where the switch keeps its word and „Aufwand“ its chevron)</Eyebrow>
        <ChatColumn width={440} testId="composer-column-440-touch">
          <MockComposer text="Gilt die 40-m-Grenze auch für das nördliche Treppenhaus?" touch>
            <AddresseeIndicator addressee={TO_AGENT} onMentionSomeone={() => undefined} />
          </MockComposer>
        </ChatColumn>
      </section>
    </>
  )
}

export default function ComposerAddresseePreviewPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') {
    notFound()
  }

  return (
    <I18nProvider initialLocale="de" fixedLocale>
      <main
        data-testid="composer-addressee-preview"
        className={cn('mx-auto flex w-full max-w-3xl flex-col gap-8 p-8 text-foreground', CHAT_COLUMN)}
      >
        <div>
          <h1 className="text-xl font-semibold">Wer die Nachricht bekommt</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Die Aussage im Composer — überall dort, wo die Nachricht nicht an {PRODUCT_NAME} geht.
            Der Standardfall bleibt still; genau das macht die anderen lesbar.
          </p>
        </div>

        <Previews />
      </main>
    </I18nProvider>
  )
}
