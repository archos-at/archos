import { LEGACY_TASK_KINDS } from '@/lib/tasks/task-vocabulary'
import { isStoredDrawingType } from './stored-drawing'

export const LEGACY_DRAFT_ROOT = '/entwuerfe/'
export const DRAFT_ROOT = '/drafts/'

export const LEGACY_GUARDRAIL_CONTEXT: Readonly<Record<string, string>> = {
  balkon: 'balcony',
  stiege: 'staircase',
  fenster: 'window',
  dachterrasse: 'roof_terrace',
}

export const LEGACY_SECTION_MARKER_KIND: Readonly<Record<string, string>> = {
  fluchtniveau: 'escape_level',
}

export const LEGACY_FIRE_ACCESS_FIELDS: Readonly<Record<string, string>> = {
  aufstellflaeche: 'staging_area',
  gebaeudeklasse: 'building_class',
}

export const LEGACY_DOCUMENT_SOURCE: Readonly<Record<string, string>> = {
  projekt: 'project',
  buero: 'office',
}

const modernizeSource = (item: unknown): unknown =>
  isRecord(item) && typeof item.source === 'string' && Object.hasOwn(LEGACY_DOCUMENT_SOURCE, item.source)
    ? { ...item, source: LEGACY_DOCUMENT_SOURCE[item.source] }
    : item

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const modernizeDraftPath = (path: string): string => {
  const trimmed = path.trimStart()
  if (trimmed.startsWith(LEGACY_DRAFT_ROOT)) return DRAFT_ROOT + trimmed.slice(LEGACY_DRAFT_ROOT.length)
  if (trimmed.startsWith(LEGACY_DRAFT_ROOT.slice(1))) {
    return DRAFT_ROOT.slice(1) + trimmed.slice(LEGACY_DRAFT_ROOT.length - 1)
  }
  return path
}

const plainPatchValue = (operation: unknown): unknown =>
  isRecord(operation) && isRecord(operation.value) && Object.hasOwn(operation.value, 'value')
    ? { ...operation, value: operation.value.value }
    : operation

const modernizeLeaf = (leaf: unknown): unknown => {
  if (!isRecord(leaf) || !isStoredDrawingType(leaf.component)) return leaf
  const { id, component, ...fields } = leaf
  return { id, component: 'stored_drawing', drawing: modernizeFields({ ...fields, type: component }) }
}

/** A stored card as the chat reads it today: old field names renamed, a retired drawing wrapped as what it is. */
export function modernizeAnswerCard(card: unknown): unknown {
  if (!isRecord(card)) return card
  if (isStoredDrawingType(card.type)) return { type: 'stored_drawing', drawing: modernizeFields(card) }
  if (card.type !== 'surface' || !Array.isArray(card.components)) return modernizeFields(card)
  return { ...card, components: card.components.map(modernizeLeaf) }
}

function modernizeFields(card: Record<string, unknown>): unknown {
  switch (card.type) {
    case 'fire_access_plan': {
      const out: Record<string, unknown> = { ...card }
      for (const [old, next] of Object.entries(LEGACY_FIRE_ACCESS_FIELDS)) {
        if (!(old in out)) continue
        if (!(next in out)) out[next] = out[old]
        delete out[old]
      }
      return out
    }
    case 'guardrail_check': {
      const context = card.context
      return typeof context === 'string' && Object.hasOwn(LEGACY_GUARDRAIL_CONTEXT, context)
        ? { ...card, context: LEGACY_GUARDRAIL_CONTEXT[context] }
        : card
    }
    case 'building_section': {
      if (!Array.isArray(card.markers)) return card
      return {
        ...card,
        markers: card.markers.map((marker: unknown) =>
          isRecord(marker) && typeof marker.kind === 'string' && Object.hasOwn(LEGACY_SECTION_MARKER_KIND, marker.kind)
            ? { ...marker, kind: LEGACY_SECTION_MARKER_KIND[marker.kind] }
            : marker
        ),
      }
    }
    case 'document_grid':
      return Array.isArray(card.documents) ? { ...card, documents: card.documents.map(modernizeSource) } : card
    case 'file_operation_proposal':
      return Array.isArray(card.operations) ? { ...card, operations: card.operations.map(modernizeSource) } : card
    case 'project_profile_patch':
      return Array.isArray(card.patch) ? { ...card, patch: card.patch.map(plainPatchValue) } : card
    case 'document_draft':
      return typeof card.path === 'string' ? { ...card, path: modernizeDraftPath(card.path) } : card
    case 'task_created':
      return typeof card.kind === 'string' && Object.hasOwn(LEGACY_TASK_KINDS, card.kind)
        ? { ...card, kind: LEGACY_TASK_KINDS[card.kind] }
        : card
    default:
      return card
  }
}
