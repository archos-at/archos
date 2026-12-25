import type { Icon } from '@modelcontextprotocol/server'
import { BRAND_MARK } from '@/lib/brand'

const INK = { light: '#0f0e0d', dark: '#fafaf9' } as const
const THEMES = ['light', 'dark'] as const

const ESCAPES: Readonly<Record<string, string>> = { '%': '%25', '<': '%3C', '>': '%3E', '#': '%23', '"': "'", ' ': '%20' }

function dataUri(svg: string): string {
  return `data:image/svg+xml,${svg.replace(/[%<>#" ]/g, (c) => ESCAPES[c] as string)}`
}

function icon(build: (ink: string) => string): Icon[] {
  return THEMES.map((theme) => ({ src: dataUri(build(INK[theme])), mimeType: 'image/svg+xml', sizes: ['any'], theme }))
}

const glyph = (d: string): Icon[] =>
  icon(
    (ink) =>
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`,
  )

const SERVER_MARK: Icon[] = icon(
  (ink) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${BRAND_MARK.viewBox}"><path fill="${ink}" d="${BRAND_MARK.path}"/></svg>`,
)

const SERVER_TILES = [
  { path: '/icons/icon-192.png', size: '192x192' },
  { path: '/icons/icon-512.png', size: '512x512' },
] as const

export function serverIcons(origin: string | null): Icon[] {
  const tiles: Icon[] = origin
    ? SERVER_TILES.map(({ path, size }) => ({ src: `${origin}${path}`, mimeType: 'image/png', sizes: [size] }))
    : []
  return [...tiles, ...SERVER_MARK]
}

export const META_TOOL_ICONS = {
  'search-operations': glyph('M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12ZM15 15l5 5'),
  'describe-operation': glyph('M7 3h7l4 4v14H7ZM14 3v4h4M10 12h5M10 16h5'),
  'call-operation': glyph('M8 5l11 7-11 7Z'),
  'read-operation': glyph('M2.5 12S6 6 12 6s9.5 6 9.5 6S18 18 12 18s-9.5-6-9.5-6ZM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z'),
  'change-operation': glyph('M4 20l1-4L16 5l3 3L8 19ZM14 7l3 3'),
  'delete-operation': glyph('M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13'),
  'report-missing-operation': glyph('M6 21V4M6 5h11l-2 4 2 4H6'),
} as const

export const RESOURCE_ICONS = {
  guide: glyph('M5 4h10a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3ZM5 17a3 3 0 0 1 3-3h10'),
  glossary: glyph('M4 5h16v11H10l-4 4v-4H4Z'),
  catalog: glyph('M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01'),
  project: glyph('M3 6h6l2 2h10v11H3Z'),
  inbox: glyph('M4 5h16v14H4ZM4 13h5l1.5 2.5h3L15 13h5'),
  'proposal-card': glyph('M4 5h16v14H4ZM8 12l3 3 5-6'),
  'plan-compare': glyph('M4 5h16v14H4ZM12 3v18M15 9h2M15 13h2'),
  'answer-evidence': glyph('M5 3h9l5 5v13H5ZM14 3v5h5M8 17v-3M12 17v-6M16 17v-4'),
  'plan-measure': glyph('M3 9h18v6H3ZM7 9v3M11 9v3M15 9v3M19 9v3'),
  'site-plan': glyph('M3 5h18v14H3ZM12 5v14M15 9h3v4h-3ZM6 9h3v6H6Z'),
  'open-points': glyph('M9 7h11M9 12h11M9 17h11M4 7l1 1 2-2M4 12l1 1 2-2M4 17l1 1 2-2'),
  'model-view': glyph('M12 3l8 4.5v9L12 21l-8-4.5v-9ZM12 12l8-4.5M12 12v9M12 12L4 7.5'),
  'question-card': glyph('M4 5h16v11H10l-4 4v-4H4ZM8 9h8M8 12h5'),
  'file-drop': glyph('M3 6h6l2 2h10v11H3ZM12 11v5M9.5 13.5L12 16l2.5-2.5'),
} as const

export const PROMPT_ICONS = {
  'project-briefing': glyph('M8 4h8v3H8ZM6 5.5V21h12V5.5M9 12h6M9 16h6'),
  'building-law-check': glyph('M12 4v16M7 20h10M5 8h14M5 8l-2.5 6a2.5 2.5 0 0 0 5 0ZM19 8l-2.5 6a2.5 2.5 0 0 0 5 0Z'),
  'move-page-here': glyph('M13 4H6v16h12v-6M20 4l-9 9M11 8v5h5'),
  'my-day': glyph('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM8 12l3 3 5-6'),
  'office-skill': glyph('M12 3l2.2 6.3L21 12l-6.8 2.7L12 21l-2.2-6.3L3 12l6.8-2.7Z'),
} as const
