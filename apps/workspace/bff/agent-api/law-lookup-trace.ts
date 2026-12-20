import type { OperationResult } from './dispatch'

export interface ObservedCall {
  readonly input: Record<string, unknown>
  readonly output: Record<string, unknown>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function firstLine(body: Record<string, unknown>): string {
  const result = body.result
  const text = typeof result === 'string' ? result : Array.isArray(result) ? result.map((b) => (isRecord(b) ? b.text : '')).join('\n') : ''
  return text.trim().split('\n')[0]!.slice(0, 300)
}

/** What a `law-lookup` span shows of a call: the question as asked and a compact outcome, never a passage's text. */
export function observedLawLookup(input: Record<string, unknown>, result: OperationResult | null): ObservedCall {
  const { projectId: _project, ...asked } = input
  if (!result) return { input: asked, output: { status: 'not_run' } }
  const body = isRecord(result.body) ? result.body : {}
  if (!result.ok) {
    const reason = typeof body.code === 'string' ? body.code : `HTTP ${result.status}`
    return { input: asked, output: { status: 'refused', reason } }
  }
  const sources = Array.isArray(body.sources) ? body.sources.filter(isRecord) : []
  const laws = [...new Set(sources.map((s) => s.title).filter((t): t is string => typeof t === 'string'))].slice(0, 10)
  return {
    input: asked,
    output: { hits: sources.length, laws, ...(sources.length === 0 ? { miss: firstLine(body) } : {}) },
  }
}
