import type { CallToolResult } from '@modelcontextprotocol/client'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { NAME_CONFLICT_REASON } from '@/lib/documents/name-conflict-wire'
import { HOUSE_MODEL, type DrawnHouse } from './house-model'
import { LETTER, LETTER_PLACE, OPEN_POINTS } from './fixtures'
import { measuredSite } from './site'
import { letterSheet, newerSheet, olderSheet } from './sheets'

export type Door = (name: string, args: Record<string, unknown>) => CallToolResult

export const answered = (structuredContent: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(structuredContent) }],
  structuredContent,
})

const refused = (status: number, code: string, details?: object): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: `Refused. (HTTP ${status}, ${code})` }],
  structuredContent: { status, code, ...(details ? { details } : {}) },
})

const unknownTool = refused(404, 'NOT_FOUND')

export function proposalDoor(start: ProposedChangeView): Door {
  let proposal = start
  return (name) => {
    if (name === 'proposal-get') return answered({ proposal })
    if (name !== 'proposal-card-apply' && name !== 'proposal-card-dismiss') return unknownTool
    if (proposal.status !== 'proposed') return refused(409, 'CONFLICT')
    const applied = name === 'proposal-card-apply'
    proposal = {
      ...proposal,
      status: applied ? 'applied' : 'dismissed',
      canDecide: false,
      decidedBy: 'user_dev',
      decidedByName: 'Anna Berger',
      decidedAt: new Date().toISOString(),
      results: applied ? [{ label: 'folder-rename', ok: true }] : null,
    } as ProposedChangeView
    return answered({ proposal })
  }
}

const picture = (svg: string): CallToolResult => ({
  content: [{ type: 'resource', resource: { uri: 'workspace://operation/document-page-picture-get/page', mimeType: 'image/svg+xml', blob: btoa(String.fromCharCode(...new TextEncoder().encode(svg))) } }],
})

export const planDoor =
  (olderId: string): Door =>
  (name, args) => {
    if (name === 'plan-compare-point') return answered({ annotation: { id: 'a-1', ...args } })
    if (name === 'plan-compare-page') return picture(args.id === olderId ? olderSheet() : newerSheet())
    return refused(404, 'NOT_FOUND')
  }

export const siteDoor: Door = (name, args) => (name === 'dxf-measure' ? measuredSite(args) : unknownTool)

export const measureDoor: Door = (name, args) => {
  if (name === 'plan-measure-page') return picture(newerSheet())
  if (name === 'plan-measure-keep') return answered({ annotation: { id: 'a-2', ...args } })
  return name === 'plan-measure-keep-rooms' ? answered({ kept: (args.rooms as unknown[]).length, annotationIds: [], skipped: [] }) : unknownTool
}

export const evidenceDoor: Door = (name, args) => {
  if (name === 'answer-evidence-place') return answered({ state: 'completed', answer: { text: null, sources: [{ name: 'Brandschutzkonzept Haus B.pdf', page: 3, regions: LETTER_PLACE }] } })
  return evidencePage(name, args)
}

const evidencePage: Door = (name, args) => (name === 'answer-evidence-page' ? picture(args.id === LETTER ? letterSheet() : newerSheet()) : unknownTool)

export const pointsDoor: Door = (name, args) => {
  if (name === 'open-points-page') return picture(newerSheet())
  if (name !== 'open-points-update') return unknownTool
  const point = OPEN_POINTS.find((one) => one.id === args.id)
  return point ? answered({ annotation: { ...point, status: args.status } }) : unknownTool
}

export function fileDoor(): Door {
  const names = new Set(['Grundriss EG.pdf'])
  let staged = 0
  return (name, args) => {
    if (name === 'file-drop-link') {
      staged += 1
      return answered({ stagedFileId: `staged-${staged}`, put: { method: 'PUT', url: `${window.location.origin}/api/documents/upload-links/preview`, headers: {} } })
    }
    if (name !== 'file-drop-file') return unknownTool
    const file = String(args.name)
    if (names.has(file) && !args.onConflict) return refused(409, 'CONFLICT', { reason: NAME_CONFLICT_REASON, name: file, existingDocumentId: 'd-1', existingName: file, suggestedName: file.replace('.', ' (2).') })
    names.add(file)
    return answered({ document: { id: `d-${names.size}` } })
  }
}

export const modelDoor =
  ({ parts, elements }: DrawnHouse): Door =>
  (name, args) => {
    if (name === 'model-view-shape') {
      const blob = parts[Number(args.part) - 1]
      return blob ? { content: [{ type: 'resource', resource: { uri: 'workspace://operation/bim-model-shape-get/shape', mimeType: 'application/gzip', blob } }] } : refused(404, 'NOT_FOUND')
    }
    const element = elements.find((one) => one.globalId === args.globalId)
    return name === 'model-view-element' && element ? answered({ op: 'element', model: HOUSE_MODEL, summary: '', element, units: { length: { symbol: 'mm' }, area: { symbol: 'm²' }, volume: { symbol: 'm³' } } }) : unknownTool
  }
