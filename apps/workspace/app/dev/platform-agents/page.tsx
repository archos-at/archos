'use client'

import type { JSX, ReactNode } from 'react'
import { notFound } from 'next/navigation'

import { I18nProvider } from '@/i18n'
import { PlatformConnect } from '@/features/agent-connect/components'
import { PLATFORM_CONNECT_FIXTURES } from '@/features/agent-connect/components/fixtures'
import { PLATFORM_MCP_RUNBOOK_URL } from '@/features/agent-connect/lib/guide'
import { HandoverCard } from '@/features/platform/components/handover-card'
import type { HandoversView } from '@/lib/agent-api/handover-wire'

let shown: HandoversView = {
  handovers: [
    { act: 'fleet_settings', handedOver: true, since: '2026-12-27T14:30:00.000Z' },
    { act: 'knowledge_publish', handedOver: false, since: null },
    { act: 'knowledge_approve', handedOver: false, since: null },
  ],
}

if (typeof window !== 'undefined' && process.env.NODE_ENV === 'development') {
  const w = window as unknown as { __platformHandoverShim?: boolean }
  if (!w.__platformHandoverShim) {
    w.__platformHandoverShim = true
    const real = window.fetch.bind(window)
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
      if (!url.startsWith('/api/platform/handovers')) return real(input, init)
      if (init?.method === 'PUT') {
        const { handedOver } = JSON.parse(String(init.body)) as { handedOver: boolean }
        const since = handedOver ? new Date().toISOString() : null
        shown = { handovers: shown.handovers.map((each) => (url.endsWith(`/${each.act}`) ? { ...each, handedOver, since } : each)) }
      }
      return Response.json(shown)
    }
  }
}

function Section({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[10.5px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h2>
      {children}
    </section>
  )
}

export default function PlatformAgentsDevPage(): JSX.Element {
  if (process.env.NODE_ENV !== 'development') notFound()

  return (
    <I18nProvider initialLocale="de">
      <main data-testid="platform-agents-preview" className="mx-auto flex max-w-3xl flex-col gap-10 p-4 text-foreground sm:p-8">
        <Section title="Konsole und Gateway eingerichtet">
          <PlatformConnect state={PLATFORM_CONNECT_FIXTURES.both} runbookHref={PLATFORM_MCP_RUNBOOK_URL} />
        </Section>
        <Section title="Nur die Konsole, Gateway nicht ausgerollt">
          <PlatformConnect state={PLATFORM_CONNECT_FIXTURES.consoleOnly} runbookHref={PLATFORM_MCP_RUNBOOK_URL} />
        </Section>
        <Section title="Keine externe Anmeldung in dieser Installation">
          <PlatformConnect state={PLATFORM_CONNECT_FIXTURES.neither} runbookHref={PLATFORM_MCP_RUNBOOK_URL} />
        </Section>
        <Section title="Bestätigungen übergeben">
          <HandoverCard />
        </Section>
      </main>
    </I18nProvider>
  )
}
