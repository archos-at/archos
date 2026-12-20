import { z } from 'zod'

export type HtmlViewTrust = 'agent' | 'foreign'

export type HtmlViewAppearance = 'light' | 'dark'

export interface HtmlViewTheme {
  appearance: HtmlViewAppearance
  variables: Readonly<Record<string, string>>
}

export const HTML_VIEW_MIN_HEIGHT = 80
export const HTML_VIEW_MAX_INLINE_HEIGHT = 640

export const SIZE_CHANGED_METHOD = 'ui/notifications/size-changed'
export const HOST_CONTEXT_CHANGED_METHOD = 'ui/notifications/host-context-changed'
export const OPEN_LINK_METHOD = 'ui/open-link'
export const LOG_MESSAGE_METHOD = 'notifications/message'
export const KEY_DOWN_METHOD = 'view/notifications/keydown'
export const MESSAGE_METHOD = 'ui/message'
export const REQUEST_DISPLAY_MODE_METHOD = 'ui/request-display-mode'

export const HTML_VIEW_DISPLAY_MODES = ['inline', 'fullscreen'] as const
export type HtmlViewDisplayMode = (typeof HTML_VIEW_DISPLAY_MODES)[number]

export const MAX_VIEW_MESSAGE_CHARS = 500

export const FORWARDED_KEYS = ['Escape'] as const

export const THEME_FRAGMENT_NAME = 'view-theme'

const VARIABLE_NAME = /^--[a-z0-9-]+$/
const VARIABLE_UNSAFE = /[;{}<>]/g
const MAX_VARIABLES = 64
const MAX_VARIABLE_CHARS = 400
const MAX_ERROR_CHARS = 500

export function clampHtmlViewHeight(height: number): number {
  return Math.min(HTML_VIEW_MAX_INLINE_HEIGHT, Math.max(HTML_VIEW_MIN_HEIGHT, Math.ceil(height)))
}

export function sanitizeThemeVariables(
  variables: Readonly<Record<string, unknown>>
): Record<string, string> {
  const clean: Record<string, string> = {}
  for (const [name, value] of Object.entries(variables).slice(0, MAX_VARIABLES)) {
    if (!VARIABLE_NAME.test(name) || typeof value !== 'string') continue
    const text = value.replace(VARIABLE_UNSAFE, '').slice(0, MAX_VARIABLE_CHARS).trim()
    if (text) clean[name] = text
  }
  return clean
}

export function hostContextMessage(theme: HtmlViewTheme) {
  return {
    jsonrpc: '2.0',
    method: HOST_CONTEXT_CHANGED_METHOD,
    params: {
      theme: theme.appearance,
      styles: { variables: sanitizeThemeVariables(theme.variables) },
    },
  } as const
}

export function htmlViewThemeFragment(theme: HtmlViewTheme): string {
  const payload = {
    appearance: theme.appearance,
    variables: sanitizeThemeVariables(theme.variables),
  }
  return `#${THEME_FRAGMENT_NAME}=${encodeURIComponent(JSON.stringify(payload))}`
}

export function linkResult(id: string | number) {
  return { jsonrpc: '2.0', id, result: {} } as const
}

export function messageResult(id: string | number, accepted: boolean) {
  return { jsonrpc: '2.0', id, result: accepted ? {} : { isError: true } } as const
}

export function displayModeResult(id: string | number, mode: HtmlViewDisplayMode) {
  return { jsonrpc: '2.0', id, result: { mode } } as const
}

export function displayModeMessage(mode: HtmlViewDisplayMode) {
  return {
    jsonrpc: '2.0',
    method: HOST_CONTEXT_CHANGED_METHOD,
    params: { displayMode: mode, availableDisplayModes: HTML_VIEW_DISPLAY_MODES },
  } as const
}

const HIDDEN_CHARACTERS =
  // eslint-disable-next-line no-control-regex -- control and bidi characters are what is removed
  /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g

export function viewMessageText(text: string): string | null {
  const clean = text.replace(HIDDEN_CHARACTERS, ' ').replace(/\s+/g, ' ').trim()
  return clean && clean.length <= MAX_VIEW_MESSAGE_CHARS ? clean : null
}

const OPENABLE_PROTOCOLS = new Set(['http:', 'https:', 'mailto:'])

export function openableLink(url: string): string | null {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }
  return OPENABLE_PROTOCOLS.has(parsed.protocol) ? parsed.href : null
}

const rpc = z.object({ jsonrpc: z.literal('2.0') })

const sizeChanged = rpc.extend({
  method: z.literal(SIZE_CHANGED_METHOD),
  params: z.object({ height: z.number().finite().nonnegative() }),
})

const openLink = rpc.extend({
  method: z.literal(OPEN_LINK_METHOD),
  id: z.union([z.string().max(64), z.number()]),
  params: z.object({ url: z.string().max(4096) }),
})

const logMessage = rpc.extend({
  method: z.literal(LOG_MESSAGE_METHOD),
  params: z.object({ level: z.literal('error'), data: z.string() }),
})

const keyDown = rpc.extend({
  method: z.literal(KEY_DOWN_METHOD),
  params: z.object({ key: z.enum(FORWARDED_KEYS) }),
})

const requestId = z.union([z.string().max(64), z.number()])

const textBlock = z.object({
  type: z.literal('text'),
  text: z.string().max(MAX_VIEW_MESSAGE_CHARS * 4),
})

const message = rpc.extend({
  method: z.literal(MESSAGE_METHOD),
  id: requestId,
  params: z.object({
    role: z.literal('user'),
    content: z.union([textBlock, z.tuple([textBlock])]),
  }),
})

const requestDisplayMode = rpc.extend({
  method: z.literal(REQUEST_DISPLAY_MODE_METHOD),
  id: requestId,
  params: z.object({ mode: z.enum(['inline', 'fullscreen', 'pip']) }),
})

export type HtmlViewFrameMessage =
  | { kind: 'size'; height: number }
  | { kind: 'link'; id: string | number; url: string }
  | { kind: 'error'; message: string }
  | { kind: 'key'; key: (typeof FORWARDED_KEYS)[number] }
  | { kind: 'ask'; id: string | number; text: string }
  | { kind: 'display-mode'; id: string | number; mode: 'inline' | 'fullscreen' | 'pip' }

function parseAgentMessage(data: unknown): HtmlViewFrameMessage | null {
  const ask = message.safeParse(data)
  if (ask.success) {
    const block = Array.isArray(ask.data.params.content)
      ? ask.data.params.content[0]
      : ask.data.params.content
    const text = viewMessageText(block.text)
    return text ? { kind: 'ask', id: ask.data.id, text } : null
  }
  const mode = requestDisplayMode.safeParse(data)
  if (mode.success) return { kind: 'display-mode', id: mode.data.id, mode: mode.data.params.mode }
  return null
}

export function parseFrameMessage(
  data: unknown,
  trust: HtmlViewTrust = 'foreign'
): HtmlViewFrameMessage | null {
  const size = sizeChanged.safeParse(data)
  if (size.success) return { kind: 'size', height: size.data.params.height }
  const link = openLink.safeParse(data)
  if (link.success) {
    const url = openableLink(link.data.params.url)
    return url ? { kind: 'link', id: link.data.id, url } : null
  }
  const log = logMessage.safeParse(data)
  if (log.success) return { kind: 'error', message: log.data.params.data.slice(0, MAX_ERROR_CHARS) }
  const key = keyDown.safeParse(data)
  if (key.success) return { kind: 'key', key: key.data.params.key }
  return trust === 'agent' ? parseAgentMessage(data) : null
}
