import 'server-only'

import { toolForCall } from './call-text'
import { needsThePerson } from './confirmation'
import { catalogCallOf } from './discovery-call'
import { isRecord } from './json-record'
import { findCallableOperation, findVisibleBackendOperation, retiredNameRefusal } from './policy'
import type { AgentPrincipal } from './principal'
import type { Why } from './refusal-reason'
import { type McpCallContext, recordOperationCalled } from './telemetry'

export const scriptCall = (name: string, args: unknown) => ({ name, input: isRecord(args) ? args : {} })

interface ScriptRefusal {
  readonly text: string
  readonly status: number
  readonly why: Why
}

export function refusedInScript(principal: AgentPrincipal, operation: string, input: unknown): ScriptRefusal | null {
  const catalog = findCallableOperation(principal, operation)
  if (!catalog && !findVisibleBackendOperation(principal, operation)) {
    const text = retiredNameRefusal(principal, operation) ?? `${operation} is not an operation this connection may run. Use search-operations to find the right name.`
    return { text, status: 404, why: {} }
  }
  const call = catalogCallOf(principal, scriptCall(operation, input))
  if (call && needsThePerson(principal, call)) {
    const text = `${operation} is destructive or the person's decision, so it does not run inside a script. Call it on its own with ${toolForCall(operation, input)}.`
    return { text, status: 403, why: { reason: 'needs_person' } }
  }
  return null
}

export function scriptCallRefusal(principal: AgentPrincipal, operation: string, input: unknown): string | null {
  return refusedInScript(principal, operation, input)?.text ?? null
}

export function recordScriptRefusal(ctx: McpCallContext, operation: string, { status, why }: ScriptRefusal): void {
  const found = findCallableOperation(ctx.principal, operation) ?? findVisibleBackendOperation(ctx.principal, operation)
  const problemCode = status === 404 ? 'UNKNOWN_OPERATION' : 'FORBIDDEN'
  recordOperationCalled(ctx, { operation: found?.name ?? null, domain: found?.domain ?? null, decision: 'refused', status, startedAt: Date.now(), variant: null, problemCode, why })
}

/** How `apps/code-runner` words its call limit; its own test holds the phrase. */
const CALL_LIMIT_SAID = 'A run may call tools at most'
const NOT_COMPILED = /^TypeScript: /

interface FinishedRun {
  readonly status: string
  readonly value: unknown
  readonly stdout: string
  readonly stderr: string
  readonly runnerFailed?: boolean
}

/** A run that ends badly on its own ended in the caller's code or its limits, unless the runner says the fault is its own. */
export function outcomeOfRun({ status, stderr, value, stdout, runnerFailed }: FinishedRun, calls: readonly { readonly ok: boolean }[]): { status: number; why?: Why } {
  if (status === 'ok') return { status: 200 }
  if (status === 'timeout') return { status: 408, why: { reason: 'script_timeout' } }
  if (JSON.stringify([stderr, value, stdout]).includes(CALL_LIMIT_SAID)) return { status: 429, why: { reason: 'script_call_limit' } }
  if (runnerFailed) return { status: 500, why: { reason: 'runner_failed' } }
  if (NOT_COMPILED.test(stderr)) return { status: 422, why: { reason: 'script_syntax' } }
  return { status: 422, why: { reason: calls.some((call) => !call.ok) ? 'script_call_refused' : 'script_error' } }
}
