import 'server-only'
import { v5 as uuidv5 } from 'uuid'
import { IFC_GLOBAL_ID } from '@/lib/annotations/viewpoint-wire'
import type { BcfComment, BcfTopic, BcfViewpoint } from '@/lib/bcf/model'
import { isoDate, writeBcf } from '@/lib/bcf/write'
import { fileSlug } from '@/lib/text/latinize'
import { revisionSeriesKey } from './revision-series'
import { rulesWithOpenWork } from './rules'
import type { BimElementVerdict, BimRuleResultWithConfirmation } from './rules'

const BCF_NAMESPACE = '8f3d6a1e-5c47-4b9e-9a2d-7e1c0b4f8a53'

const DESCRIPTION_ROWS = 12

export interface BcfModelRef {
  id: string
  filename: string
  ifcProjectGlobalId: string | null
  updatedAt: Date
}

export interface BcfExportInput {
  projectId: string
  projectName: string | null
  model: BcfModelRef
  results: readonly BimRuleResultWithConfirmation[]
  author: string
}

export interface BcfExport {
  filename: string
  bytes: Uint8Array
  topics: number
}

/** One building's topics: the same over the revisions of its model, others for another model of the project. */
const guidOf = ({ projectId, model }: BcfExportInput, ...names: string[]): string =>
  uuidv5([projectId, revisionSeriesKey(model.filename), ...names].join(':'), BCF_NAMESPACE)

function verdictLines(verdicts: readonly BimElementVerdict[], total: number, capped: boolean): string[] {
  const lines = verdicts.slice(0, DESCRIPTION_ROWS).map((verdict) => {
    const where = verdict.storeyName ? ` (${verdict.storeyName})` : ''
    return `- ${verdict.name ?? verdict.globalId}${where}: ${verdict.reading}`
  })
  const shown = Math.min(verdicts.length, DESCRIPTION_ROWS)
  if (total > shown) {
    lines.push(`- … ${capped ? 'mindestens ' : ''}${total - shown} weitere`)
  }
  return lines
}

export function bcfDescription(result: BimRuleResultWithConfirmation, model: BcfModelRef): string {
  const sections: string[] = [
    `Anforderung: ${result.thresholdDe}`,
    `Quelle: ${result.richtlinie}, Punkt ${result.clause}`,
    `Revision: ${model.filename} (${isoDate(model.updatedAt).slice(0, 10)})`,
    '',
    `Ergebnis: ${result.passed} erfüllt, ${result.failed} nicht erfüllt, ${result.undecidable} nicht entscheidbar.`,
  ]

  if (result.failures.length > 0) {
    sections.push('', 'Nicht erfüllt:', ...verdictLines(result.failures, result.failed, result.truncated))
  }
  if (result.unknowns.length > 0) {
    sections.push(
      '',
      'Nicht entscheidbar:',
      ...verdictLines(result.unknowns, result.undecidable, result.truncated)
    )
  }
  if (result.missing.length > 0) {
    sections.push(
      '',
      'Fehlende Eigenschaften:',
      ...result.missing.map((entry) => `- ${entry.path} (${entry.elements} Bauteile)`)
    )
  }

  sections.push(
    '',
    'Aus dem Prüfbuch exportiert. Orientierung, keine Rechtsberatung — die Werte stammen aus dem Modell und ersetzen keine Prüfung.'
  )
  return sections.join('\n')
}

function topicTitle(result: BimRuleResultWithConfirmation): string {
  const verdict = result.failed > 0 ? 'nicht erfüllt' : 'nicht entscheidbar'
  return `${result.richtlinie}, Punkt ${result.clause} — ${result.titleDe} (${verdict})`
}

function flaggedElements(result: BimRuleResultWithConfirmation): string[] {
  const ids = [...result.failures, ...result.unknowns]
    .map((verdict) => verdict.globalId)
    .filter((id) => IFC_GLOBAL_ID.test(id))
  return [...new Set(ids)]
}

function commentsOf(result: BimRuleResultWithConfirmation, input: BcfExportInput): BcfComment[] {
  const confirmation = result.confirmation
  if (!confirmation) return []
  const parsed = new Date(confirmation.confirmedAt)
  const stale = result.confirmationStale
    ? ' Diese Bestätigung wurde gegen eine ANDERE Modellrevision abgegeben und gilt nicht automatisch für den hier exportierten Stand.'
    : ''
  const note = confirmation.note ? ` Anmerkung: ${confirmation.note}` : ''
  return [
    {
      guid: guidOf(input, result.ruleId, 'confirmation'),
      date: Number.isNaN(parsed.getTime()) ? new Date(0) : parsed,
      author: confirmation.confirmedBy,
      text: `Im Prüfbuch manuell bestätigt.${stale}${note}`,
      modifiedDate: null,
      modifiedAuthor: null,
      viewpointGuid: null,
    },
  ]
}

function viewpointsOf(result: BimRuleResultWithConfirmation, input: BcfExportInput): BcfViewpoint[] {
  const selection = flaggedElements(result)
  if (selection.length === 0) return []
  return [
    {
      guid: guidOf(input, result.ruleId, 'viewpoint'),
      view: { clippingPlanes: [], components: { selection, defaultVisibility: true, exceptions: [], coloring: [] } },
      snapshot: null,
    },
  ]
}

function topicOf(result: BimRuleResultWithConfirmation, input: BcfExportInput): BcfTopic {
  const { model, author } = input
  const failed = result.failed > 0
  const settled = result.confirmation !== null && !result.confirmationStale
  return {
    guid: guidOf(input, result.ruleId),
    title: topicTitle(result),
    description: bcfDescription(result, model),
    topicType: failed ? 'Issue' : 'Request',
    topicStatus: settled ? 'Closed' : 'Open',
    priority: failed ? 'High' : 'Normal',
    labels: [result.richtlinie, failed ? 'nicht erfüllt' : 'nicht entscheidbar'],
    assignedTo: null,
    dueDate: null,
    stage: null,
    serverAssignedId: null,
    creationDate: model.updatedAt,
    creationAuthor: author,
    modifiedDate: null,
    modifiedAuthor: null,
    files: [{ ifcProject: model.ifcProjectGlobalId, filename: model.filename, date: model.updatedAt }],
    relatedTopics: [],
    comments: commentsOf(result, input),
    viewpoints: viewpointsOf(result, input),
  }
}

export function buildComplianceBcf(input: BcfExportInput): BcfExport {
  const topics = rulesWithOpenWork(input.results).map((result) => topicOf(result, input))
  const stem = fileSlug(input.projectName ?? '', { lowercase: false }) || 'project'
  const revision = isoDate(input.model.updatedAt).slice(0, 10)
  return {
    filename: `compliance-checks-${stem}-${revision}.bcfzip`,
    bytes: writeBcf(
      {
        projectName: input.projectName,
        topics,
        extensions: { topicTypes: [], topicStatuses: [], priorities: [], topicLabels: [], stages: [], users: [] },
      },
      '2.1'
    ),
    topics: topics.length,
  }
}
