'use client'

import { useEffect, useRef, useState } from 'react'
import { AppBridge, PostMessageTransport, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { PRODUCT_NAME } from '@/lib/brand'

export const DEFAULT_VIEW_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  "media-src 'self' data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'self'"

export function withCsp(html: string, csp: string = DEFAULT_VIEW_CSP): string {
  return html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)
}

export type FakeDoor = (name: string, args: Record<string, unknown> | undefined, log: (line: string) => void) => Promise<CallToolResult>

export interface HostedCall {
  readonly input: Record<string, unknown>
  readonly result: CallToolResult
  readonly door: FakeDoor
  readonly assistantLine: string
  readonly title: string
}

export function HostFrame({
  html,
  call,
  hostContext,
  label,
}: {
  html: string
  call: HostedCall
  hostContext: McpUiHostContext
  label: string
}) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(120)
  const [lines, setLines] = useState<string[]>([])
  const dark = hostContext.theme === 'dark'

  useEffect(() => {
    const iframe = frame.current
    const target = iframe?.contentWindow
    if (!iframe || !target) return
    const log = (line: string) => setLines((previous) => [...previous.slice(-5), line])
    const bridge = new AppBridge(
      null,
      { name: 'dev-host', version: '1.0.0' },
      { serverTools: {}, updateModelContext: { text: {} }, openLinks: {} },
      { hostContext: { ...hostContext, platform: 'web', displayMode: 'inline', containerDimensions: { maxHeight: 2000 } } },
    )
    bridge.oncalltool = (params) => call.door(params.name, params.arguments as Record<string, unknown> | undefined, log)
    bridge.onsizechange = ({ height: next }) => {
      if (typeof next === 'number') setHeight(Math.ceil(next))
    }
    bridge.onupdatemodelcontext = async (params) => {
      const text = params.content?.find((item) => item.type === 'text')
      log(`ui/update-model-context: ${text && 'text' in text ? text.text.slice(0, 160) : '(structured)'}`)
      return {}
    }
    bridge.onopenlink = async ({ url }) => {
      log(`ui/open-link ${url}`)
      return {}
    }
    bridge.oninitialized = () => {
      log('ui/notifications/initialized; sending the tool result')
      void bridge.sendToolInput({ arguments: call.input })
      void bridge.sendToolResult(call.result)
    }
    let closed = false
    void bridge.connect(new PostMessageTransport(target, target)).then(() => {
      if (!closed) iframe.srcdoc = withCsp(html)
    })
    return () => {
      closed = true
      void bridge.close()
    }
  }, [html, call, hostContext])

  return (
    <section className="flex w-[620px] max-w-full flex-col gap-2" data-testid={`host-frame-${label}`}>
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <div
        className="rounded-2xl p-4"
        style={{ background: dark ? '#1f1e1d' : '#faf9f5', border: `1px solid ${dark ? '#3d3d3a' : '#e8e6dc'}` }}
      >
        <p className="mb-3 text-sm" style={{ color: dark ? '#c2c0b6' : '#5e5d59' }}>
          Assistant: {call.assistantLine}
        </p>
        <iframe
          ref={frame}
          title={`${PRODUCT_NAME} ${call.title} (${label})`}
          sandbox="allow-scripts"
          className="block w-full border-0"
          style={{ height, colorScheme: dark ? 'dark' : 'light' }}
        />
      </div>
      <pre className="text-muted-foreground overflow-x-auto text-[11px] leading-snug" data-testid="host-log">
        {lines.join('\n')}
      </pre>
    </section>
  )
}
