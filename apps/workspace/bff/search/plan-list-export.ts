import 'server-only'
import ExcelJS from 'exceljs'
import type { Dictionary as FullDictionary } from '@/i18n/dictionaries'
import { translatorFor } from '@/i18n/namespace'
import { dossierCopy } from '@/i18n/namespaces/dossier'
import { filesCopy } from '@/i18n/namespaces/files'
import { searchExportCopy } from '@/i18n/namespaces/search-export'
import { getLocale } from '@/i18n/server'
import { interpolate, type Translator } from '@/i18n/translate'
import { recordAuditEvent } from '@/lib/audit/service'
import type { AuthorizedSession } from '@/lib/auth/types'
import { surfaceStateLabel, surfaceStateOf } from '@/lib/documents/surface-state'
import { calendarDayIn } from '@/lib/format'
import { officeTimeZone } from '@/lib/organizations/time-zone'
import { csvCell } from '@/lib/text/csv-cell'
import { listSearchDocumentsForExport } from './document-search'
import type { DocumentHit, SearchBody, SearchScopeQuery } from './search-wire'

export const PLAN_LIST_MAX_ROWS = 5000

export const PLAN_LIST_FORMATS = ['csv', 'xlsx'] as const
export type PlanListFormat = (typeof PLAN_LIST_FORMATS)[number]

export interface PlanListWording extends Pick<FullDictionary, 'dossier' | 'searchExport'> {
  files: Translator
  timeZone: string
}

type ColumnKey = keyof PlanListWording['searchExport']['columns']
type Cell = string | number | null

function currentWords(hit: DocumentHit, { searchExport }: PlanListWording): string {
  if (hit.superseded) return searchExport.no
  if (!hit.newest) return searchExport.yes
  return hit.newest.standing === 'unclear' ? searchExport.unclear : searchExport.unconfirmed
}

const COLUMNS: ReadonlyArray<{ key: ColumnKey; value: (hit: DocumentHit, wording: PlanListWording) => Cell; width: number }> = [
  { key: 'planNumber', value: (hit) => hit.planNumber, width: 14 },
  { key: 'planIndex', value: (hit) => hit.planIndex, width: 8 },
  { key: 'planDate', value: (hit) => hit.planDate, width: 12 },
  { key: 'scale', value: (hit) => hit.scale, width: 10 },
  { key: 'name', value: (hit) => hit.name, width: 40 },
  { key: 'title', value: (hit) => hit.title, width: 36 },
  {
    key: 'documentType',
    value: (hit, wording) =>
      hit.documentType ? ((wording.dossier.documentTypes as Record<string, string>)[hit.documentType] ?? hit.documentType) : null,
    width: 22,
  },
  { key: 'author', value: (hit) => hit.author, width: 22 },
  { key: 'project', value: (hit, wording) => (hit.shelf === 'project' ? hit.projectName : wording.searchExport[hit.shelf === 'personal' ? 'personalShelf' : 'officeShelf']), width: 24 },
  { key: 'folder', value: (hit) => hit.folderPath || null, width: 28 },
  { key: 'documentDate', value: (hit) => hit.documentDate, width: 12 },
  { key: 'uploadedAt', value: (hit, { timeZone }) => calendarDayIn(timeZone, new Date(hit.uploadedAt)), width: 12 },
  { key: 'uploadedBy', value: (hit) => hit.uploadedBy, width: 20 },
  { key: 'pages', value: (hit) => hit.pageCount, width: 8 },
  { key: 'current', value: currentWords, width: 10 },
  { key: 'status', value: (hit, { files }) => surfaceStateLabel(surfaceStateOf(hit.status), files), width: 16 },
]

export function renderPlanListCsv(hits: readonly DocumentHit[], wording: PlanListWording): string {
  const header = COLUMNS.map((column) => csvCell(wording.searchExport.columns[column.key])).join(';')
  const lines = hits.map((hit) => COLUMNS.map((column) => csvCell(column.value(hit, wording) ?? '')).join(';'))
  return `\uFEFF${[header, ...lines].join('\r\n')}\r\n`
}

export async function renderPlanListWorkbook(hits: readonly DocumentHit[], wording: PlanListWording): Promise<Uint8Array> {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet(wording.searchExport.sheet, { views: [{ state: 'frozen', ySplit: 1 }] })
  sheet.columns = COLUMNS.map((column) => ({ header: wording.searchExport.columns[column.key], key: column.key, width: column.width }))
  for (const hit of hits) {
    sheet.addRow(Object.fromEntries(COLUMNS.map((column) => [column.key, column.value(hit, wording)])))
  }
  sheet.getRow(1).font = { bold: true }
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

export interface ExportedPlanList {
  filename: string
  mediaType: string
  bytes: Uint8Array
}

export async function exportPlanList(
  session: AuthorizedSession,
  scopeQuery: SearchScopeQuery,
  body: SearchBody,
  format: PlanListFormat,
  request?: Request,
  now: Date = new Date()
): Promise<ExportedPlanList> {
  const { scope, hits } = await listSearchDocumentsForExport(session, scopeQuery, body, PLAN_LIST_MAX_ROWS)
  const [locale, timeZone] = await Promise.all([getLocale(), officeTimeZone(session.organizationId)])
  const wording: PlanListWording = {
    dossier: dossierCopy.messages[locale],
    searchExport: searchExportCopy.messages[locale],
    files: translatorFor(filesCopy, locale),
    timeZone,
  }
  const bytes =
    format === 'csv'
      ? new TextEncoder().encode(renderPlanListCsv(hits, wording))
      : await renderPlanListWorkbook(hits, wording)
  await recordAuditEvent({
    organizationId: session.organizationId,
    actor: { userId: session.userId, email: session.email },
    action: 'search.plan_list.exported',
    targetType: 'organization',
    targetId: session.organizationId,
    metadata: { format, scope: scope.kind, documentCount: hits.length, filtered: Boolean(body.filters), text: Boolean(body.text) },
    request,
  })
  return {
    filename: `${interpolate(wording.searchExport.fileName, { date: calendarDayIn(timeZone, now) })}.${format}`,
    mediaType: format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes,
  }
}
