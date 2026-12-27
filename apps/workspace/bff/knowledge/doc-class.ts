import { authorityTag, kindForLane, KIND_TO_SIGNAL, type SourceSignal } from '@/lib/source-kinds'
import { DEFAULT_DOC_CLASS, DOCUMENT_CLASSES, LEGACY_DOC_CLASSES } from '@/shared/vocabularies.generated'

export const DOC_CLASSES = DOCUMENT_CLASSES

export type DocClass = (typeof DOC_CLASSES)[number]

const DOC_CLASS_LANES: Record<DocClass, string> = {
  oib_guideline: 'building_law_oib',
  oib_guide: 'building_law_oib_guide',
  oib_explanatory_note: 'building_law_oib_explanatory_note',
  oib_definitions: 'building_law_oib_definitions',
  oib_reference: 'building_law_oib_reference',
  oib_amendment: 'building_law_oib_amendment',
  external_standard: 'external_standard',
  law: 'building_law_ris',
  other: 'building_law_base',
}

const CLASS_OF_LEGACY_KEY: Readonly<Record<string, DocClass>> = LEGACY_DOC_CLASSES

const BINDING_OIB_CLASSES: ReadonlySet<DocClass> = new Set(['oib_guideline', 'oib_definitions'])

export const asDocClass = (value: string | null | undefined): DocClass | undefined => {
  if (!value) return undefined
  const current = CLASS_OF_LEGACY_KEY[value] ?? value
  return (DOC_CLASSES as readonly string[]).includes(current) ? (current as DocClass) : undefined
}

export const resolveDocClass = (value: string | null | undefined): DocClass =>
  asDocClass(value) ?? DEFAULT_DOC_CLASS

export const suggestedDocClass = (file: {
  docClass: string | null
  docClassSuggestion: string | null
}): DocClass | undefined => {
  const suggestion = asDocClass(file.docClassSuggestion)
  return suggestion && suggestion !== resolveDocClass(file.docClass) ? suggestion : undefined
}

export const docClassSignal = (docClass: string | null | undefined): SourceSignal =>
  KIND_TO_SIGNAL[kindForLane(DOC_CLASS_LANES[resolveDocClass(docClass)])]

export const docClassAuthority = (
  docClass: string | null | undefined
): 'OIB' | 'RIS' | 'ÖNORM' | null => {
  const tag = authorityTag(DOC_CLASS_LANES[resolveDocClass(docClass)])
  return tag === 'OIB' || tag === 'RIS' || tag === 'ÖNORM' ? tag : null
}

export const isOibBinding = (docClass: string | null | undefined): boolean =>
  BINDING_OIB_CLASSES.has(resolveDocClass(docClass))
