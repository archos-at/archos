import { z } from 'zod'
import type { Exposure } from './exposure.config'
import type { AgentOperation, DoorOperation, MergedOperation } from './operation'
import { mergeOperations, variantKey, variantsOfRoutes } from './variants'

const load = async () => ({})

export const FAKE_OPERATIONS: readonly AgentOperation[] = [
  {
    name: 'project-list',
    domain: 'projects',
    summary: 'List the projects the person can open',
    description: 'Returns every project the signed-in person is a member of. Call this first; its ids feed every project operation.',
    method: 'GET',
    path: '/api/projects',
    load,
  },
  {
    name: 'project-member-add',
    domain: 'projects',
    summary: 'Add a person to a project',
    description: 'Adds an organization member to a project with a role. The user id comes from organization-member-list.',
    method: 'POST',
    path: '/api/projects/[id]/members',
    params: z.object({ id: z.string().describe('The project id, from project-list.') }),
    body: z.object({ userId: z.string(), role: z.enum(['viewer', 'editor']) }).strict(),
    load,
  },
  {
    name: 'project-delete',
    domain: 'projects',
    summary: 'Delete a project',
    description: 'Deletes the project and everything in it. Cannot be undone. Ask the person first.',
    method: 'DELETE',
    path: '/api/projects/[id]',
    params: z.object({ id: z.string() }),
    load,
  },
  {
    name: 'workspace-search',
    domain: 'documents',
    summary: 'Search documents by words',
    description: 'A POST that only reads: finds documents whose text matches the query.',
    method: 'POST',
    path: '/api/search',
    body: z.object({ text: z.string().min(1) }),
    readOnly: true,
    load,
  },
  {
    name: 'project-folder-access-set',
    domain: 'folders',
    summary: 'Widen access to a folder',
    description: 'Grants a role access to a restricted folder. Changes who may read its documents.',
    method: 'POST',
    path: '/api/folders/[id]/access',
    params: z.object({ id: z.string() }),
    body: z.object({ role: z.string() }),
    sensitivity: 'access',
    load,
  },
]

export const platformOverviewCalls: Request[] = []

export const PLATFORM_FAKE_OPERATIONS: readonly AgentOperation[] = [
  {
    name: 'platform-overview-get',
    domain: 'platform',
    summary: 'Platform overview across all organizations',
    description: 'Every organization with its headline figures. Start here for organization ids.',
    method: 'GET',
    path: '/api/platform/overview',
    load: async () => ({
      GET: async (request: Request) => {
        platformOverviewCalls.push(request)
        return Response.json({ organizations: [] })
      },
    }),
  },
  {
    name: 'platform-model-defaults-update',
    domain: 'platform',
    summary: 'Set the fleet-wide default models',
    description: 'Replaces the complete set of default models; it moves every organization at once.',
    method: 'PUT',
    path: '/api/platform/model-defaults',
    destructive: true,
    load,
  },
  {
    name: 'platform-audit-portal-link',
    domain: 'platform',
    summary: 'Get an Admin Portal link to the platform audit log',
    description: 'Generates a short-lived Admin Portal link to the platform audit log; a credential.',
    method: 'POST',
    path: '/api/platform/audit-portal',
    idempotent: false,
    sensitivity: 'secret',
    load,
  },
]

export const FAKE_EXPOSURE: Readonly<Record<string, Exposure>> = {
  'project-list': { external: true, agent: true },
  'project-member-add': { external: true, agent: true },
  'project-delete': { external: true, agent: true },
  'workspace-search': { external: true, agent: true },
  'project-folder-access-set': { external: true, agent: false, reason: 'sensitive: Piloti never proposes it' },
  'platform-overview-get': { external: false, agent: false, platform: true },
  'platform-model-defaults-update': { external: false, agent: false, platform: true },
  'platform-audit-portal-link': { external: false, agent: false, platform: true },
}

export const PINNED_OPERATION: AgentOperation = {
  name: 'task-delegate',
  domain: 'tasks',
  summary: 'Hand a goal to a background run',
  description: 'Starts a run that works on the goal in the background and reports back in the conversation.',
  method: 'POST',
  path: '/api/projects/[id]/tasks/delegate',
  params: z.object({ id: z.string() }),
  body: z.object({ goal: z.string() }).strict(),
  load,
}

export const PINNED_EXPOSURE: Readonly<Record<string, Exposure>> = {
  'task-delegate': { external: true, agent: 'tool', agentWrites: 'direct', reason: 'the agent hands a goal on in the turn' },
}

const labelRoute = (name: string, method: AgentOperation['method'], summary: string): AgentOperation => ({
  name,
  domain: 'documents',
  summary,
  description: `${summary} on one document, by its id from document-list.`,
  method,
  path: `/api/documents/[id]/labels/${name}`,
  params: z.object({ id: z.string() }),
  ...(method === 'DELETE' ? {} : { body: z.object({ label: z.string() }).strict() }),
  load,
})

export const LABEL_ROUTES: readonly AgentOperation[] = [
  labelRoute('label-add', 'POST', 'Add a label'),
  labelRoute('label-remove', 'DELETE', 'Remove a label'),
  labelRoute('label-lock', 'POST', 'Lock the labels'),
]

export const LABEL_CHANGE = mergeOperations({
  name: 'label-change',
  domain: 'documents',
  summary: 'Add, remove or lock a document’s labels',
  description: 'Changes the labels of one document: `act` add puts one on, remove takes it off, lock freezes them.',
  discriminator: 'act',
  variants: {
    add: LABEL_ROUTES[0] as AgentOperation,
    remove: LABEL_ROUTES[1] as AgentOperation,
    lock: LABEL_ROUTES[2] as AgentOperation,
  },
})

export const LABEL_EXPOSURE: Readonly<Record<string, Exposure>> = {
  [variantKey('label-change', 'add')]: { external: true, agent: true },
  [variantKey('label-change', 'remove')]: { external: true, agent: true },
  [variantKey('label-change', 'lock')]: {
    external: false,
    agent: false,
    withheld: { category: 'ui-state', reason: 'a lock a person sets in the label picker of the document view' },
  },
}

export function fakeCatalog(operations: readonly AgentOperation[], merged: readonly MergedOperation[] = []) {
  const variants = variantsOfRoutes(merged)
  const door: readonly DoorOperation[] = [...operations.filter((op) => !variants.has(op.name)), ...merged]
  const findOperation = (name: string) => operations.find((op) => op.name === name)
  const findMergedOperation = (name: string) => merged.find((op) => op.name === name)
  const variantOfRoute = (name: string) => variants.get(name)
  return {
    AGENT_OPERATIONS: operations,
    MERGED_OPERATIONS: merged,
    DOOR_OPERATIONS: door,
    findOperation,
    findMergedOperation,
    findDoorOperation: (name: string): DoorOperation | undefined => findMergedOperation(name) ?? findOperation(name),
    variantOfRoute,
    variantKeyOfRoute: (name: string) => {
      const of = variants.get(name)
      return of && variantKey(of.operation, of.variant)
    },
    routeNamesOf: (name: string) => {
      const routes = [...variants].filter(([, of]) => of.operation === name).map(([route]) => route)
      return routes.length > 0 ? routes : undefined
    },
    isVariantRoute: (name: string) => variants.has(name),
    renamedTo: (_name: string): string | undefined => undefined,
  }
}

export function withFakeExposure<T extends { EXPOSURE: Readonly<Record<string, Exposure>> }>(real: T): T {
  return { ...real, EXPOSURE: { ...real.EXPOSURE, ...FAKE_EXPOSURE, ...LABEL_EXPOSURE } }
}
