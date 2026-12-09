'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useApp, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/react-with-deps'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { I18nProvider, resolveLocale, useTranslations } from '@/i18n'
import { answerCardCopy } from '@/i18n/namespaces/answer-card'
import { applyHostTheme } from '../host-theme'
import { askOfResult } from './ask-of-result'
import { useAskProgress, type HostApp } from './ask-progress'
import { AnswerView } from './answer-view'

export const APP_INFO = { name: 'answer-card', version: '1.0.0' } as const

function useOpenLink(app: HostApp): { open: (url: string) => void; refused: string | null } {
  const [refused, setRefused] = useState<string | null>(null)
  const open = useCallback(
    (url: string) => {
      setRefused(null)
      void app
        .openLink({ url })
        .then((result) => {
          if (result.isError) setRefused(url)
        })
        .catch(() => setRefused(url))
    },
    [app],
  )
  return { open, refused }
}

function Unreadable() {
  const t = useTranslations(answerCardCopy)
  return <p className="text-muted-foreground text-sm" data-testid="mcp-app-unreadable">{t('unreadable')}</p>
}

function CardBody({ result, app }: { result: CallToolResult | null; app: HostApp }) {
  const t = useTranslations(answerCardCopy)
  const initial = useMemo(() => askOfResult(result), [result])
  const { ask, following } = useAskProgress(app, initial)
  const { open, refused } = useOpenLink(app)
  if (!result) {
    return <p className="card-caption text-muted-foreground" data-testid="mcp-app-waiting">{t('waiting')}</p>
  }
  if (!ask) return <Unreadable />
  return (
    <>
      <AnswerView ask={ask} following={following} open={open} />
      {refused ? (
        <p className="text-muted-foreground mt-2 text-xs break-all" data-testid="answer-link-refused">
          {t('linkRefused', { url: refused })}
        </p>
      ) : null}
    </>
  )
}

export function AnswerCardFrame({
  result,
  hostContext,
  app,
}: {
  result: CallToolResult | null
  hostContext: McpUiHostContext | undefined
  app: HostApp
}) {
  useEffect(() => applyHostTheme(hostContext), [hostContext])
  const locale = resolveLocale(hostContext?.locale)
  return (
    <I18nProvider key={locale} initialLocale={locale} fixedLocale>
      <main className="text-foreground font-sans antialiased" data-testid="mcp-app-answer-card">
        <CardBody result={result} app={app} />
      </main>
    </I18nProvider>
  )
}

export function AnswerCardApp() {
  const [result, setResult] = useState<CallToolResult | null>(null)
  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>(undefined)
  const { app, error } = useApp({
    appInfo: APP_INFO,
    capabilities: { availableDisplayModes: ['inline'] },
    onAppCreated: (created) => {
      created.ontoolresult = (params) => setResult(params as CallToolResult)
      created.onhostcontextchanged = (changed) => setHostContext((previous) => ({ ...previous, ...changed }))
    },
  })
  useEffect(() => {
    if (app) setHostContext((previous) => ({ ...app.getHostContext(), ...previous }))
  }, [app])
  if (error) {
    console.error('[mcp-app] could not connect to the host', error)
    return <UnconnectedFrame />
  }
  if (!app) return null
  return <AnswerCardFrame result={result} hostContext={hostContext} app={app} />
}

function UnconnectedFrame() {
  const locale = resolveLocale(typeof navigator === 'undefined' ? undefined : navigator.language)
  return (
    <I18nProvider initialLocale={locale} fixedLocale>
      <main className="text-foreground font-sans antialiased" data-testid="mcp-app-answer-card">
        <Unreadable />
      </main>
    </I18nProvider>
  )
}
