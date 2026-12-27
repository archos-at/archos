import { CALLOUT_TONES, type CalloutTone } from '@/lib/text/page-directives'

export const isCalloutTone = (value: unknown): value is CalloutTone => (CALLOUT_TONES as readonly unknown[]).includes(value)

export const RENDERED_FENCES = ['mermaid', 'excalidraw', 'html'] as const
export const isRenderedFence = (language: string | null | undefined): boolean =>
  (RENDERED_FENCES as readonly string[]).includes((language ?? '').toLowerCase())

const DOCUMENT_HREF = /^\/app\/[^\s?#]*\?(?:[^\s#]*&)?doc=([0-9a-f-]{36})(?:[&#]|$)/i

export const documentIdIn = (href: string | null | undefined): string | null => DOCUMENT_HREF.exec(href ?? '')?.[1]?.toLowerCase() ?? null
