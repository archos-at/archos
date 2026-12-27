import 'server-only'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { z } from 'zod'
import type { JsonSchemaNode } from '@/lib/api/zod-json-schema'
import { answerShapeOf, answerTypeOf } from './answer-shape'
import { layerSchema, resolveField } from './layered-schema'
import { featureValueResult, problemCodeOf, refusalStatusOf } from './discovery-call'
import { unknownOperation } from './unknown-operation'
import { flatInputSchemaOf, flatVariantSchemaOf, outlineSchemaOf, routeDescription } from './discovery-input-schema'
import type { BackendOperation } from './backend-operations'
import { flatWords } from './input-words'
import { isRecord } from './json-record'
import { whyIssues } from './refusal-reason'
import { failure, RECORD_KEYS, SOURCES_KEY, said } from './discovery-results'
import { describedText } from './print'
import {
  type AgentOperation,
  CODE_MODE_LINE,
  type MergedOperation,
  type VariantRoutes,
  annotationsOf,
  codeValuesOf,
  descriptionOf,
  destructiveWhen,
  isCodeOperation,
  isCodeTier,
  isDestructiveVariant,
  isShelfRoutes,
  routesOf,
} from './operation'
import {
  featureValueRefusal,
  findCallableOperation,
  findVisibleBackendOperation,
  visibleVariants,
  withheldValueFeature,
} from './policy'
import { renamedTo } from './catalog'
import { takesOneCallTool } from './discovery-meta-tools'
import { CLASS_TOOLS, classOf, classesOfVariant, toolsOf } from './operation-class'
import type { AgentPrincipal } from './principal'
import { RUN_FILES_IN_A_SCRIPT } from './run-files'
import { offersScriptRun } from './script-run-offer'
import { type McpCallContext, recordOperationCalled } from './telemetry'

const describeInput = z.object({
  name: z.string().min(1),
  field: z.string().min(1).max(200).optional(),
  variant: z.string().min(1).max(80).optional(),
})

function schemaView(opName: string, schema: JsonSchemaNode, field: string | undefined): { shown: Record<string, unknown> } | { refusal: CallToolResult } {
  const root = schema as Record<string, unknown>
  const resolved = field === undefined ? { node: root } : resolveField(root, field)
  if ('error' in resolved) return { refusal: failure(`describe-operation ${opName}: ${resolved.error}`) }
  const { schema: inputSchema, layered } = layerSchema(resolved.node, field ?? '')
  return { shown: { ...(field === undefined ? {} : { field }), ...(layered ? { layered: true } : {}), inputSchema } }
}

const TEXT_ANSWER = 'Text to read: what was found or done, then a table or the fields, then what is missing and the call for more.'

const IN_A_SCRIPT = 'A script-run call resolves to the JSON object the operation answers, or { result } for a list or any other value.'

const FILE_ANSWER = 'A file: an MCP resource item (base64, up to 5 MiB) beside a one-line text, or a time-limited resource_link.'

const IMAGE_ANSWER = 'An image the operation returns is an image block in content only.'

const SCRIPT_TEXT = 'A script-run call resolves to { result'

function backendAnswer(principal: AgentPrincipal, op: BackendOperation): string {
  if (!offersScriptRun(principal)) return `Text to read. ${IMAGE_ANSWER}`
  const keys = [...(op.answersWithSources ? [SOURCES_KEY] : []), ...(op.answersWithRecords ? RECORD_KEYS : [])]
  const script =
    keys.length === 0
      ? `${SCRIPT_TEXT} }, the same text.`
      : `${SCRIPT_TEXT}, ${keys.join(', ')} }: result is the same text, uncut, and the other keys are what the operation read ` +
        `as records (only those it has)${op.answersWithSources ? '; sources are the passages, in the order the text numbers them' : ''}.`
  return `Text to read. ${script} ${IMAGE_ANSWER} ${RUN_FILES_IN_A_SCRIPT}`
}

function answerOf(principal: AgentPrincipal, routes: readonly AgentOperation[], shaped = false): string {
  const inScript = offersScriptRun(principal)
  const answersFiles = routes.some((route) => route.binaryResponse)
  const file = inScript ? `${FILE_ANSWER} ${RUN_FILES_IN_A_SCRIPT}` : FILE_ANSWER
  if (routes.every((route) => route.binaryResponse)) return file
  return [TEXT_ANSWER, ...(inScript && !shaped ? [IN_A_SCRIPT] : []), ...(answersFiles ? [`A variant that answers a file: ${file}`] : [])].join(' ')
}

function answerFields(principal: AgentPrincipal, routes: VariantRoutes): { answer: string; scriptAnswer?: string } {
  const shape = offersScriptRun(principal) ? answerShapeOf(routes) : undefined
  return { answer: answerOf(principal, routesOf(routes), shape !== undefined), ...(shape ? { scriptAnswer: shape } : {}) }
}

type Described = { described: Record<string, unknown> } | { refusal: CallToolResult }

function openedType(principal: AgentPrincipal, name: string, routes: VariantRoutes, field: string | undefined): Described | null {
  const answerType = field !== undefined && offersScriptRun(principal) ? answerTypeOf(routes, field) : undefined
  return answerType ? { described: { name, field, answerType } } : null
}

const CODE_TIER = { tier: 'code', runsFrom: CODE_MODE_LINE } as const

function codeTierOf(codeOnly: boolean): Partial<typeof CODE_TIER> {
  return codeOnly ? CODE_TIER : {}
}

function valueLine(op: MergedOperation, value: string, codeOnly: boolean, oneTool: boolean): string {
  const routes = op.variants[value] as VariantRoutes
  const tool = oneTool || codeOnly ? '' : ` [${classesOfVariant(routes).map((each) => CLASS_TOOLS[each]).join(', ')}]`
  return `${routes.summary}${isDestructiveVariant(routes) ? ' (destructive)' : ''}${codeOnly ? ' (code mode only)' : ''}${tool}`
}

function callWith(ctx: McpCallContext, tools: () => string): { callWith?: string } {
  return takesOneCallTool(ctx.principal) ? {} : { callWith: tools() }
}

function describedMerged(ctx: McpCallContext, op: MergedOperation, field: string | undefined, variant: string | undefined): Described {
  const values = visibleVariants(ctx.principal, op)
  if (variant === undefined) {
    const view = schemaView(op.name, outlineSchemaOf(op, values), field)
    if ('refusal' in view) return view
    const code = codeValuesOf(op, values)
    const variants = Object.fromEntries(values.map((value) => [value, valueLine(op, value, code.includes(value), takesOneCallTool(ctx.principal))]))
    const when = destructiveWhen(op, values)
    const marks = isCodeOperation(op, values)
      ? CODE_TIER
      : code.length > 0
        ? { codeOnly: code, runsFrom: `${op.discriminator} ${code.join(', ')}: ${CODE_MODE_LINE}` }
        : {}
    return {
      described: {
        name: op.name,
        domain: op.domain,
        summary: op.summary,
        description: flatWords(descriptionOf(op, values)),
        annotations: annotationsOf(op, values),
        ...(when ? { destructiveWhen: when } : {}),
        ...callWith(ctx, () => toolsOf(op, values)),
        sensitivity: null,
        discriminator: op.discriminator,
        variants,
        ...marks,
        next: `describe-operation with { name: "${op.name}", variant: <${op.discriminator}> } shows one ${op.discriminator}'s input.`,
        answer: answerOf(ctx.principal, values.flatMap((value) => routesOf(op.variants[value] as VariantRoutes))),
        ...view.shown,
      },
    }
  }
  const feature = withheldValueFeature(ctx.principal, op, variant)
  if (feature) return { refusal: featureValueResult(featureValueRefusal(ctx.principal, op, variant, feature), feature) }
  if (!values.includes(variant)) {
    return { refusal: failure(`describe-operation ${op.name}: ${op.discriminator} is one of ${values.join(', ')}, not "${variant}".`) }
  }
  const routes = op.variants[variant] as VariantRoutes
  const route = isShelfRoutes(routes) ? routes.project : routes
  const opened = openedType(ctx.principal, op.name, routes, field)
  if (opened) return opened
  const view = schemaView(op.name, flatVariantSchemaOf(op, variant), field)
  if ('refusal' in view) return view
  return {
    described: {
      name: op.name,
      variant,
      domain: op.domain,
      summary: routes.summary,
      description: flatWords(routeDescription(routes)),
      annotations: { ...annotationsOf(route), title: routes.summary },
      ...callWith(ctx, () => classesOfVariant(routes).map((each) => CLASS_TOOLS[each]).join(', ')),
      sensitivity: route.sensitivity ?? null,
      ...answerFields(ctx.principal, routes),
      ...codeTierOf(isCodeTier(routes)),
      ...view.shown,
    },
  }
}

function described(ctx: McpCallContext, name: string, field: string | undefined, variant?: string): Described | null {
  const backend = findVisibleBackendOperation(ctx.principal, name)
  if (backend) {
    const view = schemaView(backend.name, backend.inputSchema as JsonSchemaNode, field)
    if ('refusal' in view) return view
    return {
      described: {
        name: backend.name,
        domain: backend.domain,
        summary: backend.summary,
        description: backend.description,
        annotations: backend.annotations,
        ...callWith(ctx, () => CLASS_TOOLS[classOf(backend.annotations)]),
        sensitivity: null,
        answer: backendAnswer(ctx.principal, backend),
        ...view.shown,
      },
    }
  }
  const op = findCallableOperation(ctx.principal, name)
  if (!op) return null
  if ('variants' in op) return describedMerged(ctx, op, field, variant)
  const opened = openedType(ctx.principal, op.name, op, field)
  if (opened) return opened
  const view = schemaView(op.name, flatInputSchemaOf(op), field)
  if ('refusal' in view) return view
  return {
    described: {
      name: op.name,
      domain: op.domain,
      summary: op.summary,
      description: flatWords(op.description),
      annotations: annotationsOf(op),
      ...callWith(ctx, () => toolsOf(op)),
      sensitivity: op.sensitivity ?? null,
      ...answerFields(ctx.principal, op),
      ...codeTierOf(op.tier === 'code'),
      ...view.shown,
    },
  }
}

export function describedForSearch(ctx: McpCallContext, name: string, value: string | undefined): Record<string, unknown> | null {
  const found = described(ctx, name, undefined, value)
  return found && 'described' in found ? found.described : null
}

export function describeOperation(ctx: McpCallContext, args: unknown): CallToolResult {
  const startedAt = Date.now()
  const parsed = describeInput.safeParse(args)
  if (!parsed.success) {
    const why = whyIssues(parsed.error.issues)
    recordOperationCalled(ctx, { operation: 'describe-operation', domain: null, decision: 'refused', status: 400, startedAt, why })
    return failure('describe-operation needs { name, field?, variant? }.')
  }
  const found = described(ctx, parsed.data.name, parsed.data.field, parsed.data.variant)
  if (!found) {
    const refusal = unknownOperation(ctx, parsed.data.name)
    recordOperationCalled(ctx, { operation: 'describe-operation', domain: null, decision: 'refused', status: refusalStatusOf(refusal), startedAt, ...problemCodeOf(refusal) })
    return refusal
  }
  if ('refusal' in found) {
    const reason = parsed.data.field === undefined && parsed.data.variant !== undefined ? 'unknown_variant' : 'wrong_value'
    const fields = [reason === 'unknown_variant' ? 'variant' : 'field']
    const status = isRecord(found.refusal.structuredContent) ? refusalStatusOf(found.refusal) : 400
    recordOperationCalled(ctx, { operation: 'describe-operation', domain: null, decision: 'refused', status, startedAt, ...(status === 403 ? problemCodeOf(found.refusal) : { why: { reason, fields } }) })
    return found.refusal
  }
  const domain = typeof found.described.domain === 'string' ? found.described.domain : null
  recordOperationCalled(ctx, { operation: 'describe-operation', domain, decision: 'run', status: 200, startedAt })
  const to = renamedTo(parsed.data.name)
  const notice = to && to !== parsed.data.name ? `"${parsed.data.name}" is now ${to}; call ${to} instead.` : undefined
  const { answerType } = found.described
  const text = typeof answerType === 'string' ? `${parsed.data.name} answers with this type:\n${answerType}` : describedText(found.described)
  return said(notice ? `${notice}\n\n${text}` : text, found.described)
}
