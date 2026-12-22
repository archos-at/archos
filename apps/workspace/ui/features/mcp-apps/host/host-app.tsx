'use client'

import { StrictMode, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { useApp, type App, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/react-with-deps'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { I18nProvider, resolveLocale, useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import type { AppViewName } from '@/lib/agent-api/catalog/app-views'
import { applyHostTheme } from './host-theme'
import { PressesProvider, pressesIn } from './presses'

export type HostApp = Pick<App, 'callServerTool' | 'updateModelContext' | 'sendMessage' | 'getHostCapabilities' | 'openLink' | 'requestDisplayMode'>

export interface ViewProps {
  app: HostApp
  input: Readonly<Record<string, unknown>> | null
  result: CallToolResult | null
  hostContext: McpUiHostContext | undefined
}

interface FrameProps {
  name: AppViewName
  hostContext: McpUiHostContext | undefined
  children: ReactNode
}

export function HostFrame({ name, hostContext, children }: FrameProps) {
  useEffect(() => applyHostTheme(hostContext), [hostContext])
  const locale = resolveLocale(hostContext?.locale ?? (typeof navigator === 'undefined' ? undefined : navigator.language))
  return (
    <I18nProvider key={locale} initialLocale={locale} fixedLocale>
      <main className="text-foreground p-0.5 font-sans antialiased" data-testid={`mcp-app-${name}`}>
        {children}
      </main>
    </I18nProvider>
  )
}

export function Notice({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p role="status" className="text-muted-foreground text-sm" data-testid={testId}>
      {children}
    </p>
  )
}

export function Unreadable() {
  const t = useTranslations(mcpAppsCopy)
  return <Notice testId="mcp-app-unreadable">{t('unreadable')}</Notice>
}

export function Waiting() {
  const t = useTranslations(mcpAppsCopy)
  return <Notice testId="mcp-app-waiting">{t('waiting')}</Notice>
}

interface ViewDefinition {
  name: AppViewName
  View: ComponentType<ViewProps>
  fullscreen?: boolean
}

function HostedView({ name, View, fullscreen = false }: ViewDefinition) {
  const [input, setInput] = useState<ViewProps['input']>(null)
  const [result, setResult] = useState<CallToolResult | null>(null)
  const [hostContext, setHostContext] = useState<McpUiHostContext | undefined>(undefined)
  const { app, error } = useApp({
    appInfo: { name, version: '1.0.0' },
    capabilities: { availableDisplayModes: fullscreen ? ['inline', 'fullscreen'] : ['inline'] },
    onAppCreated: (created) => {
      created.ontoolinput = (params) => setInput(params.arguments ?? {})
      created.ontoolresult = (params) => setResult(params as CallToolResult)
      created.onhostcontextchanged = (changed) => setHostContext((previous) => ({ ...previous, ...changed }))
    },
  })
  useEffect(() => {
    if (app) setHostContext((previous) => ({ ...app.getHostContext(), ...previous }))
  }, [app])
  useEffect(() => {
    if (error) console.error('[mcp-app] could not connect to the host', error)
  }, [error])
  if (!app && !error) return null
  return (
    <HostFrame name={name} hostContext={hostContext}>
      <PressesProvider value={pressesIn(result)}>{app ? <View app={app} input={input} result={result} hostContext={hostContext} /> : <Unreadable />}</PressesProvider>
    </HostFrame>
  )
}

export function mountView(definition: ViewDefinition): void {
  const root = document.getElementById('root')
  if (!root) return
  createRoot(root).render(
    <StrictMode>
      <HostedView {...definition} />
    </StrictMode>,
  )
}
