import { type McpServer, ResourceTemplate, completable, fromJsonSchema } from '@modelcontextprotocol/server'
import { SKILL_SEARCH_MAX } from '@/lib/skills/types'
import vocabulary from '@/lib/text/operation-search-vocabulary.json'
import { findMergedOperation } from '../catalog'
import { CORE_WORKFLOWS, type CoreWorkflowStep } from '../core-workflows'
import { readOperationBody, takesOneCallTool } from '../discovery'
import { PROMPT_ICONS, RESOURCE_ICONS } from '../icons'
import { AGENT_DOMAINS, annotationsOf, codeValuesOf, isCodeOperation, isMerged } from '../operation'
import {
  doorOfPrincipal,
  findVisibleBackendOperation,
  findVisibleOperation,
  findVisibleRouteOperation,
  offersOfficeServer,
  visibleBackendOperations,
  visibleOperations,
  visibleVariants,
} from '../policy'
import type { AgentPrincipal } from '../principal'
import type { McpCallContext } from '../telemetry'
import { DOOR_DOCS, type DoorDoc } from './docs.generated'
import { PRODUCT_NAME } from '@/lib/brand'
import { DEPLOY_TEXT, PERSON_SURFACE } from './cache-hints'
import { INBOX_URI } from '@/lib/realtime/door-events'
import { resourceError, throwIfBroken } from './read-failure'

export const GUIDE_URI = 'workspace://guide'
export const GLOSSARY_URI = 'workspace://glossary'
export const CATALOG_URI = 'workspace://catalog'

export const CODE_MODE_NOTE =
  'Rare bulk and maintenance values run only from code mode (script-run); search-operations with `code: true` ranks them.'
export const PROJECT_URI_TEMPLATE = 'workspace://project/{projectId}'

const PLACEHOLDER = /\{\{(\w+)\}\}/g

export function placeholdersOf(doc: DoorDoc): string[] {
  return [...new Set([...DOOR_DOCS[doc].matchAll(PLACEHOLDER)].map((match) => match[1]))]
}

export function fillDoc(doc: DoorDoc, values: Readonly<Record<string, string | undefined>>): string {
  return DOOR_DOCS[doc].replace(PLACEHOLDER, (_, key: string) => values[key]?.trim() ?? '')
}

export function glossaryText(): string {
  const search = Object.entries(vocabulary.terms as Record<string, string[]>)
    .map(([term, meanings]) => `- ${term}: ${meanings.join(', ')}`)
    .join('\n')
  return `${DOOR_DOCS['glossary.md'].trimEnd()}\n\n${search}\n`
}

function stepText(step: CoreWorkflowStep): string {
  const merged = findMergedOperation(step.operation)
  return merged && step.value ? `\`${step.operation}\` \`${merged.discriminator}: ${step.value}\`` : `\`${step.operation}\``
}

function runsStep(principal: AgentPrincipal, step: CoreWorkflowStep): boolean {
  const op = findVisibleOperation(principal, step.operation)
  if (!op) return findVisibleBackendOperation(principal, step.operation) !== undefined
  return !isMerged(op) || !step.value || visibleVariants(principal, op).includes(step.value)
}

export function guideText(principal?: AgentPrincipal): string {
  const runnable = CORE_WORKFLOWS.filter((workflow) => !principal || workflow.steps.every((step) => runsStep(principal, step)))
  const lines = runnable.map((workflow) => `- ${workflow.goal} ${workflow.steps.map(stepText).join(' → ')}`)
  const workflows = `## Common workflows\n\nThe fewest operations that do each, in order:\n\n${lines.join('\n')}`
  const server = principal && offersOfficeServer(principal) ? `\n\n${DOOR_DOCS['office-server.md'].trimEnd()}` : ''
  return `${DOOR_DOCS['guide.md'].trimEnd()}${server}\n\n${workflows}\n`
}

export function catalogText(ctx: McpCallContext): string {
  const rows = [
    ...visibleOperations(ctx.principal)
      .filter((op) => !isCodeOperation(op, isMerged(op) ? visibleVariants(ctx.principal, op) : undefined))
      .map((op) => ({ name: op.name, domain: op.domain, summary: op.summary, read: annotationsOf(op).readOnlyHint === true })),
    ...visibleBackendOperations(ctx.principal).map((op) => ({ name: op.name, domain: op.domain, summary: op.summary, read: op.annotations.readOnlyHint === true })),
  ]
  const domains = [...new Set<string>([...AGENT_DOMAINS, ...rows.map((row) => row.domain)])]
  const sections = domains.flatMap((domain) => {
    const ops = rows.filter((row) => row.domain === domain).sort((a, b) => a.name.localeCompare(b.name))
    if (ops.length === 0) return []
    return [`## ${domain}\n\n${ops.map((op) => `- \`${op.name}\` (${op.read ? 'read' : 'write'}): ${op.summary}`).join('\n')}\n`]
  })
  const code = visibleOperations(ctx.principal).some((op) =>
    isMerged(op) ? codeValuesOf(op, visibleVariants(ctx.principal, op)).length > 0 : op.tier === 'code',
  )
  const codeLine = code ? `\n${CODE_MODE_NOTE}\n` : ''
  const how = takesOneCallTool(ctx.principal) ? 'call-operation' : 'read-operation, change-operation or delete-operation'
  return `# Operations you can run\n\nRun one with ${how}; describe-operation shows its input.\n\n${sections.join('\n')}${codeLine}`
}

interface DoorPrompt {
  name: string
  title: string
  description: string
  args: Readonly<Record<string, string>>
}

const PROJECT = 'The project: its name, the name people call it, or its id.'
const PROJECT_OR_LIBRARY = 'Where it goes: a project by its name or id, "office" for the office library, or "mine" for the person’s own files.'

export const DOOR_PROMPTS: readonly DoorPrompt[] = [
  {
    name: 'project-briefing',
    title: 'Brief me on a project',
    description: 'Where a project stands: what is decided, what is open, and who it waits on.',
    args: { project: PROJECT },
  },
  {
    name: 'building-law-check',
    title: 'Check a question against building law',
    description: 'What the OIB guidelines and Austrian law require of a project, quoted at the clause.',
    args: { project: PROJECT, question: 'What to check, in the words the person would use, e.g. "escape routes".' },
  },
  {
    name: 'move-page-here',
    title: 'Move a page here',
    description: 'Takes one page of another tool you are connected to, such as Notion, over as a page here.',
    args: { page: 'The page: its link or its title.', project: PROJECT_OR_LIBRARY },
  },
  {
    name: 'my-day',
    title: 'What is on my plate',
    description: 'What waits for the signed-in person across projects: decisions first, then news.',
    args: {},
  },
]

export const promptDoc = (name: string): DoorDoc => `prompts/${name}.md` as DoorDoc

type Completer = (value: string) => Promise<string[]>

export const COMPLETION_LIMIT = 20

interface ListedProject {
  id: string
  name: string
  projectName?: string | null
  status?: string
  siteAddress?: string | null
}

async function projectsMatching(ctx: McpCallContext, value: string): Promise<ListedProject[]> {
  const query = value.trim() ? { nameContains: value.trim() } : {}
  const read = await readOperationBody(ctx, 'project-list', { query })
  return 'refusal' in read || !Array.isArray(read.body) ? [] : (read.body as ListedProject[])
}

function completersFor(ctx: McpCallContext): Readonly<Record<string, Completer>> {
  return {
    project: async (value) =>
      [...new Set((await projectsMatching(ctx, value)).map((project) => project.projectName ?? project.name))].slice(0, COMPLETION_LIMIT),
    skill: async (value) => {
      const wanted = value.trim().toLowerCase()
      return (await skillNames(ctx)).filter((name) => name.toLowerCase().includes(wanted)).slice(0, COMPLETION_LIMIT)
    },
  }
}

function argsSchema(args: Readonly<Record<string, string>>, completers: Readonly<Record<string, Completer>>) {
  const properties = Object.fromEntries(Object.entries(args).map(([key, description]) => [key, { type: 'string', description }]))
  const schema = fromJsonSchema({ type: 'object', properties, required: Object.keys(args), additionalProperties: false } as Parameters<typeof fromJsonSchema>[0])
  const shape = Object.fromEntries(
    Object.keys(args).flatMap((key) => {
      const complete = completers[key]
      return complete ? [[key, completable(fromJsonSchema({ type: 'string' }), (value) => complete(String(value ?? '')))]] : []
    }),
  )
  return Object.assign(schema, { shape })
}

const userMessage = (text: string) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text } }] })

async function skillNames(ctx: McpCallContext): Promise<string[]> {
  const read = await readOperationBody(ctx, 'skill-get', { view: 'search', query: { limit: SKILL_SEARCH_MAX } })
  if ('refusal' in read) return []
  return ((read.body as { skills?: { name: string }[] } | null)?.skills ?? []).map((skill) => skill.name)
}

async function officeSkillText(ctx: McpCallContext, name: string): Promise<string> {
  const read = await readOperationBody(ctx, 'skill-get', { params: { name: name.trim() } })
  const skill = 'refusal' in read ? null : (read.body as { skill?: { name: string; body: string } } | null)?.skill
  if (skill?.body) return fillDoc('prompts/office-skill.md', { skill: skill.name, body: skill.body })
  const names = (await skillNames(ctx)).join(', ')
  return `No enabled skill is named "${name}". The office's skills: ${names || 'none'}.`
}

export function offersDoorGuide(ctx: McpCallContext): boolean {
  return doorOfPrincipal(ctx.principal) === 'office' && ctx.principal.credential !== 'turn'
}

export function offersProjectResource(ctx: McpCallContext): boolean {
  return offersDoorGuide(ctx) && findVisibleRouteOperation(ctx.principal, 'project-overview-get') !== undefined
}

export function offersInboxResource(ctx: McpCallContext): boolean {
  return offersDoorGuide(ctx) && findVisibleRouteOperation(ctx.principal, 'inbox-list') !== undefined
}

export function offersListening(ctx: McpCallContext): boolean {
  return offersProjectResource(ctx) || offersInboxResource(ctx)
}

export const MAX_RESOURCE_SUBSCRIPTIONS = 50

const PROJECT_URI = /^workspace:\/\/project\/([A-Za-z0-9_-]{1,120})$/

export async function readableUris(ctx: McpCallContext, uris: readonly string[]): Promise<string[]> {
  const inbox = uris.includes(INBOX_URI) && offersInboxResource(ctx) ? [INBOX_URI] : []
  return [...inbox, ...(await readableProjectUris(ctx, uris))]
}

async function readableProjectUris(ctx: McpCallContext, uris: readonly string[]): Promise<string[]> {
  if (!offersProjectResource(ctx)) return []
  const candidates = [...new Set(uris)].filter((uri) => PROJECT_URI.test(uri)).slice(0, MAX_RESOURCE_SUBSCRIPTIONS)
  const readable = await Promise.all(
    candidates.map(async (uri) => {
      const id = PROJECT_URI.exec(uri)?.[1] ?? ''
      const read = await readOperationBody(ctx, 'project-get', { view: 'overview', params: { id } })
      throwIfBroken(uri, read)
      return 'refusal' in read ? null : uri
    }),
  )
  return readable.filter((uri): uri is string => uri !== null)
}

export function registerDoorGuide(server: McpServer, ctx: McpCallContext): void {
  if (!offersDoorGuide(ctx)) return
  const markdown = (uri: string, text: string) => ({ contents: [{ uri, mimeType: 'text/markdown', text }] })
  const completers = completersFor(ctx)
  server.registerResource(
    'guide',
    GUIDE_URI,
    { title: 'Working in ' + PRODUCT_NAME, description: 'How the workspace fits together, how ids flow, and which operation reads what.', mimeType: 'text/markdown', icons: RESOURCE_ICONS.guide, cacheHint: PERSON_SURFACE },
    async () => markdown(GUIDE_URI, guideText(ctx.principal)),
  )
  server.registerResource(
    'glossary',
    GLOSSARY_URI,
    { title: PRODUCT_NAME + ' glossary', description: 'The office’s German words and the catalog’s English ones.', mimeType: 'text/markdown', icons: RESOURCE_ICONS.glossary, cacheHint: DEPLOY_TEXT },
    async () => markdown(GLOSSARY_URI, glossaryText()),
  )
  server.registerResource(
    'catalog',
    CATALOG_URI,
    { title: 'Operations you can run', description: 'Every operation this connection may run, by domain, and whether it reads or writes.', mimeType: 'text/markdown', icons: RESOURCE_ICONS.catalog, cacheHint: PERSON_SURFACE },
    async () => markdown(CATALOG_URI, catalogText(ctx)),
  )
  if (offersProjectResource(ctx)) registerProjectResource(server, ctx)
  if (offersInboxResource(ctx)) registerInboxResource(server, ctx)
  for (const prompt of DOOR_PROMPTS) {
    const doc = promptDoc(prompt.name)
    const config = { title: prompt.title, description: prompt.description, icons: PROMPT_ICONS[prompt.name as keyof typeof PROMPT_ICONS] }
    if (Object.keys(prompt.args).length === 0) {
      server.registerPrompt(prompt.name, config, () => userMessage(fillDoc(doc, {})))
    } else {
      server.registerPrompt(prompt.name, { ...config, argsSchema: argsSchema(prompt.args, completers) }, (args) =>
        userMessage(fillDoc(doc, args as Record<string, string | undefined>)),
      )
    }
  }
  if (findVisibleOperation(ctx.principal, 'skill-get')) {
    server.registerPrompt(
      'office-skill',
      {
        title: 'Use one of the office’s skills',
        description: 'Follow one of the office’s own written procedures, by its name.',
        icons: PROMPT_ICONS['office-skill'],
        argsSchema: argsSchema({ skill: 'The skill’s name, as the skills page in ' + PRODUCT_NAME + ' shows it.' }, completers),
      },
      async (args) => userMessage(await officeSkillText(ctx, String((args as { skill?: unknown }).skill ?? ''))),
    )
  }
}

function registerInboxResource(server: McpServer, ctx: McpCallContext): void {
  server.registerResource(
    'inbox',
    INBOX_URI,
    {
      title: 'What waits for you',
      description: 'The open requests in the signed-in person’s inbox, the overdue first. Subscribe to it to hear when it changes.',
      mimeType: 'application/json',
      icons: RESOURCE_ICONS.inbox,
    },
    async () => {
      const read = await readOperationBody(ctx, 'inbox-get', { view: 'list', query: { filter: 'pending' } })
      if ('refusal' in read) throw resourceError(INBOX_URI, read)
      return { contents: [{ uri: INBOX_URI, mimeType: 'application/json', text: JSON.stringify(read.body) }] }
    },
  )
}

function registerProjectResource(server: McpServer, ctx: McpCallContext): void {
  const template = new ResourceTemplate(PROJECT_URI_TEMPLATE, {
    list: async () => ({
      resources: (await projectsMatching(ctx, '')).map((project) => ({
        uri: `workspace://project/${project.id}`,
        name: project.projectName ?? project.name,
        description: [project.name, project.status, project.siteAddress].filter(Boolean).join(' · '),
        mimeType: 'application/json',
      })),
    }),
    complete: {
      projectId: async (value) =>
        (await projectsMatching(ctx, '')).map((project) => project.id).filter((id) => id.startsWith(value)).slice(0, COMPLETION_LIMIT),
    },
  })
  server.registerResource(
    'project',
    template,
    { title: 'A project', description: 'One project’s overview: its profile summary, counts and latest activity.', mimeType: 'application/json', icons: RESOURCE_ICONS.project },
    async (uri, variables) => {
      const id = String(variables.projectId ?? '')
      const read = await readOperationBody(ctx, 'project-get', { view: 'overview', params: { id } })
      if ('refusal' in read) throw resourceError(uri.href, read)
      return { contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(read.body) }] }
    },
  )
}
