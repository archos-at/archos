'use client'

import { useEffect, useRef, useState } from 'react'
import { AppBridge, PostMessageTransport, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import type { CallToolResult } from '@modelcontextprotocol/client'
import { PRODUCT_NAME } from '@/lib/brand'
import type { Door } from './fake-doors'

export interface Scene {
  label: string
  says: string
  hostContext: McpUiHostContext
  input: Record<string, unknown>
  result: CallToolResult
  door: () => Door
  /** Origins the view declares it connects to, as its resource does. */
  connects?: boolean
}

const cspOf = (connectTo: string): string =>
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
  `media-src 'self' data:; connect-src ${connectTo}; frame-src 'none'; object-src 'none'; base-uri 'self'`

const withCsp = (html: string, csp: string): string =>
  html.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${csp}">`)

export function HostFrame({ html, scene }: { html: string; scene: Scene }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const [height, setHeight] = useState(120)
  const [lines, setLines] = useState<string[]>([])
  const { hostContext, label, says } = scene
  const dark = hostContext.theme === 'dark'

  useEffect(() => {
    const iframe = frame.current
    const target = iframe?.contentWindow
    if (!iframe || !target) return
    const log = (line: string) => setLines((previous) => [...previous.slice(-5), line])
    const door = scene.door()
    const bridge = new AppBridge(
      null,
      { name: 'dev-host', version: '1.0.0' },
      { serverTools: {}, openLinks: {}, updateModelContext: { text: {} }, message: { text: {} } },
      { hostContext: { ...hostContext, platform: 'web', displayMode: 'inline', containerDimensions: { maxHeight: 2000 } } },
    )
    bridge.oncalltool = async ({ name, arguments: args = {} }) => {
      log(`tools/call ${name} ${JSON.stringify(args)}`)
      await new Promise((settle) => setTimeout(settle, 300))
      return door(name, args)
    }
    bridge.onopenlink = async ({ url }) => {
      log(`ui/open-link ${url}`)
      return {}
    }
    bridge.onmessage = async ({ content }) => {
      const text = content.find((item) => item.type === 'text')
      log(`ui/message: ${text && 'text' in text ? text.text : '(structured)'}`)
      return {}
    }
    bridge.onsizechange = ({ height: next }) => {
      if (typeof next === 'number') setHeight(Math.ceil(next))
    }
    bridge.onupdatemodelcontext = async (params) => {
      const text = params.content?.find((item) => item.type === 'text')
      log(`ui/update-model-context: ${text && 'text' in text ? text.text : '(structured)'}`)
      return {}
    }
    bridge.oninitialized = () => {
      log('ui/notifications/initialized; sending the tool result')
      void bridge.sendToolInput({ arguments: scene.input })
      void bridge.sendToolResult(scene.result)
    }
    let closed = false
    void bridge.connect(new PostMessageTransport(target, target)).then(() => {
      if (!closed) iframe.srcdoc = withCsp(html, cspOf(scene.connects ? window.location.origin : "'none'"))
    })
    return () => {
      closed = true
      void bridge.close()
    }
  }, [html, scene, hostContext])

  return (
    <section className="flex w-[720px] max-w-full flex-col gap-2" data-testid={`host-frame-${label}`}>
      <p className="text-muted-foreground text-xs font-medium">{label}</p>
      <div
        className="rounded-2xl p-4"
        style={{ background: dark ? '#1f1e1d' : '#faf9f5', border: `1px solid ${dark ? '#3d3d3a' : '#e8e6dc'}` }}
      >
        <p className="mb-3 text-sm" style={{ color: dark ? '#c2c0b6' : '#5e5d59' }}>
          Assistant: {says}
        </p>
        <iframe
          ref={frame}
          title={`${PRODUCT_NAME} (${label})`}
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
