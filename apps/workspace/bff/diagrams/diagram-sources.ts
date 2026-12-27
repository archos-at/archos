export const DIAGRAM_SOURCE_KINDS = ['mermaid', 'excalidraw'] as const
export type DiagramSourceKind = (typeof DIAGRAM_SOURCE_KINDS)[number]

export const MAX_SOURCE_BYTES_BY_KIND: Readonly<Record<DiagramSourceKind, number>> = {
  mermaid: 32 * 1024,
  excalidraw: 512 * 1024,
}

export const MAX_DIAGRAM_SVG_BYTES = 1024 * 1024

export const MAX_DIAGRAM_SOURCE_BYTES = Math.max(...Object.values(MAX_SOURCE_BYTES_BY_KIND))

export const MAX_DIAGRAM_SVG_DEPTH = 64
