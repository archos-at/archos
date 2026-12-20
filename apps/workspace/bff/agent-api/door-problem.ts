import type { CallToolResult } from '@modelcontextprotocol/server'
import type { OperationResult } from './dispatch'
import { withFirstWords } from './first-words'

export const DOOR_PROBLEM_TYPE_BASE = 'urn:problem-type:'

const TITLES: Readonly<Record<number, string>> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  412: 'Precondition Failed',
  413: 'Content Too Large',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
}

export interface DoorProblem {
  type: string
  title: string
  status: number
  detail: string
  code: string
  details?: unknown
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const SEND: Readonly<Record<string, string>> = {
  missing: 'send it',
  string_type: 'send text',
  string_too_short: 'send longer text',
  string_too_long: 'send shorter text',
  int_type: 'send a whole number',
  int_parsing: 'send a whole number',
  float_type: 'send a number',
  float_parsing: 'send a number',
  bool_type: 'send true or false',
  bool_parsing: 'send true or false',
  uuid_parsing: 'send a UUID',
  uuid_type: 'send a UUID',
  list_type: 'send a list',
  dict_type: 'send an object',
  extra_forbidden: 'leave it out; it is not an input of this operation',
}

const PLACES = new Set(['body', 'query', 'path', 'params'])

function expectedOf(issue: Record<string, unknown>): string | null {
  const ctx = isRecord(issue.ctx) ? issue.ctx : {}
  const expected = ctx.expected
  return typeof expected === 'string' && expected.trim() !== '' ? expected : null
}

export function validationRefusalText(detail: unknown): string | null {
  if (!Array.isArray(detail) || detail.length === 0) return null
  const lines: string[] = []
  for (const issue of detail) {
    if (!isRecord(issue) || !Array.isArray(issue.loc) || typeof issue.msg !== 'string') return null
    const path = issue.loc.filter((part) => typeof part === 'string' || typeof part === 'number')
    const field = (PLACES.has(String(path[0])) ? path.slice(1) : path).join('.') || 'the input'
    const kind = typeof issue.type === 'string' ? issue.type : ''
    const expected = expectedOf(issue)
    const format = isRecord(issue.ctx) && typeof issue.ctx.format === 'string' ? issue.ctx.format : ''
    const uuid = kind === 'invalid_format' && (format === 'uuid' || format === 'guid')
    const send = expected
      ? `send one of ${expected}`
      : uuid
        ? 'send a UUID'
        : (SEND[kind] ?? `${issue.msg.charAt(0).toLowerCase()}${issue.msg.slice(1)}`)
    lines.push(`\`${field}\`: ${send}.`)
  }
  return `The input was refused. ${lines.join(' ')}`
}

export function problemOf(status: number, body: unknown, fallbackCode = `HTTP_${status}`): DoorProblem {
  const record = isRecord(body) ? body : {}
  const detail =
    typeof record.detail === 'string'
      ? record.detail
      : typeof record.error === 'string'
        ? record.error
        : typeof body === 'string' && body.trim() !== ''
          ? body.slice(0, 2000)
          : (validationRefusalText(record.detail) ?? `The server answered HTTP ${status}.`)
  const code = typeof record.code === 'string' ? record.code : fallbackCode
  const type = typeof record.type === 'string' ? record.type : `${DOOR_PROBLEM_TYPE_BASE}${code.toLowerCase()}`
  return {
    type,
    title: TITLES[status] ?? (typeof record.title === 'string' ? record.title : 'Error'),
    status,
    detail,
    code,
    ...(record.details === undefined ? {} : { details: record.details }),
  }
}

export function problemFailure(text: string, status: number, code: string, detail?: string): CallToolResult {
  const said = withFirstWords(status, text)
  return {
    isError: true,
    content: [{ type: 'text', text: said }],
    structuredContent: { problem: problemOf(status, { error: detail ? `${detail} ${said}` : said, code }) },
  }
}

export const READ_GATE_DETAIL = 'The read gate refused this read in this conversation.'

export function refusalResult(result: OperationResult, hint = ''): CallToolResult {
  const problem = problemOf(result.status, result.body)
  const body = isRecord(result.body) ? result.body : {}
  const raw = typeof body.error === 'string' ? body.error : problem.detail
  const message = result.status === 404 && /^not found[.\s]*$/i.test(raw.trim()) ? 'Not found or no access.' : raw
  const said = withFirstWords(result.status, hint ? `${message.replace(/[.\s]+$/, '')}. ${hint}` : message)
  const details = problem.details === undefined ? '' : `\nDetails: ${JSON.stringify(problem.details)}`
  return {
    isError: true,
    content: [{ type: 'text', text: `${said}${details}` }],
    structuredContent: { problem: { ...problem, detail: said } },
  }
}
