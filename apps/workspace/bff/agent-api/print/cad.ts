import { isRecord } from '../json-record'
import { type Row, isEmpty } from './cell'
import type { Layout } from './columns'
import type { Section } from './page'
import { type Column, recordsIn, table } from './table'

const column = (label: string, of: (row: Row) => unknown, key = label): Column => ({ label, keys: [key], of })
const plainColumn = (label: string, key = label): Column => column(label, (row) => row[key], key)
const valueOf = (value: unknown): unknown => (isRecord(value) || Array.isArray(value) ? JSON.stringify(value) : value)

const ELEMENT_COLUMNS = [plainColumn('guid'), plainColumn('type'), plainColumn('id', 'elementId'), plainColumn('story')]

function elements(body: Row): Layout {
  const properties = recordsIn(body.columns)
  const unknown = Array.isArray(body.unknownColumns) ? body.unknownColumns : []
  return {
    noun: 'elements',
    rows: recordsIn(body.rows),
    columns: [
      ...ELEMENT_COLUMNS,
      ...properties.map(({ key, unit }) =>
        column(isEmpty(unit) ? String(key) : `${String(key)} [${String(unit)}]`, (row) => (isRecord(row.values) ? valueOf(row.values[String(key)]) : undefined))
      ),
    ],
    ...(typeof body.total === 'number' ? { total: body.total } : {}),
    notes: unknown.length > 0 ? [`No property is called ${unknown.join(', ')}: find its key with view: properties.`] : [],
  }
}

const CHANGE_COLUMNS = [
  plainColumn('guid'),
  plainColumn('element', 'elementId'),
  plainColumn('type'),
  plainColumn('action'),
  plainColumn('field'),
  column('before', (row) => valueOf(row.before)),
  column('after', (row) => valueOf(row.after)),
]

const isChange = (body: Row): boolean => Array.isArray(body.changes) && typeof body.id === 'string' && 'cadProjectName' in body

export function cadChange(body: Row): Layout | null {
  if (!isChange(body)) return null
  const outcome = isRecord(body.outcome) ? body.outcome : {}
  const error = isRecord(outcome.error) ? outcome.error : null
  return {
    noun: 'changed values',
    rows: recordsIn(body.changes),
    columns: CHANGE_COLUMNS,
    head: [`Change ${String(body.id)}, "${String(body.title)}", in ${String(body.cadProjectName)}: ${String(body.status)}.`],
    facts: [
      ...(typeof outcome.verified === 'number' ? [`read back: ${outcome.verified} as planned, ${String(outcome.unverified ?? 0)} not confirmed`] : []),
      ...(error ? [`${String(error.code)}: ${String(error.message)}`] : []),
    ],
  }
}

const inFileOfModel = (rows: readonly Row[]): string => rows.map((row) => `${String(row.type)} ${String(row.inFile)} of ${String(row.inModel)}`).join(', ')

const isShort = (row: Row): boolean => Number(row.inFile) < Number(row.inModel)

function coverageFacts(coverage: unknown): string[] {
  if (!Array.isArray(coverage)) return ['not counted: how much of the open model the exported file holds']
  const counted = recordsIn(coverage)
  const short = counted.filter(isShort)
  return [`in the exported file: ${inFileOfModel(counted)}`, ...(short.length > 0 ? [`INCOMPLETE, tell the person: ${inFileOfModel(short)}`] : [])]
}

const FINDING_COLUMNS = [plainColumn('globalId'), plainColumn('name'), plainColumn('storey', 'storeyName'), plainColumn('reading')]

export function cadCheck(body: Row): Layout | null {
  const check = body.status === 'checked' && isRecord(body.check) ? body.check : null
  const report = check && isRecord(check.report) ? check.report : null
  if (!check || !report) return null
  const rules = recordsIn(report.rules)
  const sections: Section[] = rules.flatMap((rule) => {
    const named = `${String(rule.source)} ${String(rule.clause)}, ${String(rule.title)} (${String(rule.threshold)})`
    return [
      ['not met', recordsIn(rule.failures), rule.failed] as const,
      ['undecidable, the model does not say', recordsIn(rule.unknowns), rule.undecidable] as const,
    ].flatMap(([verdict, found, count]) =>
      found.length > 0 ? [table(found, FINDING_COLUMNS, `${named}: ${String(count)} ${verdict}`).section] : []
    )
  })
  return {
    noun: 'rules',
    rows: rules,
    columns: [plainColumn('rule', 'ruleId'), plainColumn('title'), plainColumn('met', 'passed'), plainColumn('not met', 'failed'), plainColumn('undecidable')],
    head: [`Checked ${String(check.cadProjectName)} as it was open at ${String(check.checkedAt)}: ${String(report.elementCount)} elements.`],
    facts: [
      ...coverageFacts(report.coverage),
      `building class: ${String(report.buildingClass ?? 'not stated in the project')}`,
      `main use: ${String(report.mainUse ?? 'not stated in the project')}`,
      ...(report.truncated === true ? ['the model was larger than the check reads; the rest was not judged'] : []),
    ],
    sections,
    notes: ['It orients and is no proof of compliance.'],
  }
}

export function cadRead(body: Row): Layout | null {
  if (Array.isArray(body.rows) && Array.isArray(body.columns) && Array.isArray(body.unknownColumns)) return elements(body)
  return cadChange(body) ?? cadCheck(body)
}

export function cadShow(body: Row): Layout | null {
  if (typeof body.shown !== 'number') return null
  const missing = Array.isArray(body.notFound) ? body.notFound : []
  return {
    noun: 'elements not found',
    rows: missing.map((id) => ({ id })),
    columns: [plainColumn('id')],
    head: [`Shown in Archicad: ${body.shown} ${body.shown === 1 ? 'element' : 'elements'}.`],
  }
}
