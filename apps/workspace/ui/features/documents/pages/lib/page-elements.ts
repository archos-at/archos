import {
  CALLOUT_DIRECTIVE,
  CALLOUT_TONES,
  COLUMN_DIRECTIVE,
  COLUMNS_DIRECTIVE,
  CONTENTS_DIRECTIVE,
  FILE_CARD_DIRECTIVE,
  MAX_COLUMNS,
  OPEN_POINTS_DIRECTIVE,
  PAGE_CARD_DIRECTIVE,
  PERSON_DIRECTIVE,
  toggleLevel,
  type CalloutTone,
  type ToggleLevel,
} from '@/lib/text/page-directives'
import { CITE_DIRECTIVE } from '@/lib/text/page-citations'

export { CALLOUT_TONES, MAX_COLUMNS, toggleLevel, type CalloutTone, type ToggleLevel }
export const isCalloutTone = (value: unknown): value is CalloutTone => (CALLOUT_TONES as readonly unknown[]).includes(value)

export const CALLOUT = CALLOUT_DIRECTIVE
export const TOGGLE = 'details'
export const COLUMNS = COLUMNS_DIRECTIVE
export const COLUMN = COLUMN_DIRECTIVE

export const PAGE_CARD = PAGE_CARD_DIRECTIVE
export const FILE_CARD = FILE_CARD_DIRECTIVE
export const CONTENTS = CONTENTS_DIRECTIVE
export const OPEN_POINTS = OPEN_POINTS_DIRECTIVE

export const PERSON = PERSON_DIRECTIVE
export const CITE = CITE_DIRECTIVE

export const RENDERED_FENCES = ['mermaid', 'excalidraw', 'html'] as const
export const isRenderedFence = (language: string | null | undefined): boolean =>
  (RENDERED_FENCES as readonly string[]).includes((language ?? '').toLowerCase())

const DOCUMENT_HREF = /^\/app\/[^\s?#]*\?(?:[^\s#]*&)?doc=([0-9a-f-]{36})(?:[&#]|$)/i

export const documentIdIn = (href: string | null | undefined): string | null => DOCUMENT_HREF.exec(href ?? '')?.[1]?.toLowerCase() ?? null
