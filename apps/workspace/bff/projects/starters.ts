import type { DossierDocumentType } from '@/lib/documents/dossier'
import { documentDisplayName } from '@/lib/documents/display-name'
import type { Starter, StarterKind } from './project-starters-types'

export const STARTER_COUNT = 3

/** How many of the newest files the questions are drawn from. */
export const STARTER_POOL = 30

const KIND_OF: Partial<Record<DossierDocumentType, StarterKind>> = {
  meeting_minutes: 'decisions',
  permit: 'conditions',
  fire_safety_concept: 'requirements',
  soil_report: 'requirements',
  structural_analysis: 'requirements',
  building_physics: 'requirements',
  expert_report: 'requirements',
  zoning_plan: 'requirements',
  contract: 'agreed',
  offer: 'agreed',
  specification: 'agreed',
  submission_drawing: 'shown',
  construction_drawing: 'shown',
  site_plan: 'shown',
}

const RANK: readonly StarterKind[] = ['decisions', 'conditions', 'requirements', 'agreed', 'shown', 'summary']

interface ReadDocument {
  filename: string
  displayName: string | null
  finding: string | null
  documentType: string | null
  superseded: boolean | null
}

/** Three questions at most, one kind once while other kinds remain, only about files that were read. */
export function startersFrom(documents: readonly ReadDocument[]): Starter[] {
  const askable = documents
    .filter((document) => document.finding?.trim() && !document.superseded)
    .map((document) => ({
      kind: KIND_OF[document.documentType as DossierDocumentType] ?? ('summary' as const),
      documentName: documentDisplayName(document),
    }))
    .sort((a, b) => RANK.indexOf(a.kind) - RANK.indexOf(b.kind))
  const firstOfKind = askable.filter((starter, index) => askable.findIndex(({ kind }) => kind === starter.kind) === index)
  const others = askable.filter((starter) => !firstOfKind.includes(starter))
  return [...firstOfKind, ...others].slice(0, STARTER_COUNT)
}
