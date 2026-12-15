// @disk-inputs: app/api/internal/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join, relative } from 'node:path'
import { callsTo, parseSource } from '@/test-utils/source-ast'

const INTERNAL_DIR = dirname(fileURLToPath(import.meta.url))

function findRouteFiles(dir: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) found.push(...findRouteFiles(path))
    else if (entry.name === 'route.ts') found.push(path)
  }
  return found
}

const CAPABILITY_CEILING = 16

const INTERNAL_ROUTES: Record<string, 'runtime' | 'ingest' | 'ops' | 'ingress' | 'capability'> = {
  'bim/query/route.ts': 'capability',
  'bim/source/route.ts': 'capability',
  'cross-project/brief/route.ts': 'capability',
  'cross-project/projects/route.ts': 'capability',
  'cross-project/search/route.ts': 'capability',
  'document-annotations/route.ts': 'capability',
  'document-file/route.ts': 'capability',
  'document-versions/route.ts': 'capability',
  'document-versions/[versionId]/content/route.ts': 'capability',
  'estate-tree/route.ts': 'capability',
  'memory/route.ts': 'capability',
  'personal-memory/route.ts': 'capability',
  'personal-memory/forget/route.ts': 'capability',
  'project-intake/route.ts': 'capability',
  'proposals/route.ts': 'capability',
  'tasks/route.ts': 'capability',

  'agent-profiler-spans/route.ts': 'runtime',
  'chat-screening/route.ts': 'runtime',
  'citation-events/route.ts': 'runtime',
  'conversations/[id]/messages/[messageId]/stages/route.ts': 'runtime',
  'conversations/[id]/messages/[messageId]/steps/route.ts': 'runtime',
  'conversations/[id]/messages/route.ts': 'runtime',
  'conversations/[id]/restricted-use/route.ts': 'runtime',
  'design-system/route.ts': 'runtime',
  'document-ids/route.ts': 'ingest',
  'document-pages/route.ts': 'runtime',
  'drawing-symbol-sorting/route.ts': 'runtime',
  'files/grant/route.ts': 'runtime',
  'llm-credential/route.ts': 'runtime',
  'memory/digest/route.ts': 'runtime',
  'model-overrides/route.ts': 'runtime',
  'platform-lessons/digest/route.ts': 'runtime',
  'reasoning-efforts/route.ts': 'runtime',
  'retrieval-settings/route.ts': 'runtime',
  'runs/[runId]/envelope/route.ts': 'runtime',
  'runs/[runId]/ledger/route.ts': 'runtime',
  'runs/by-job/[backendJobId]/report/route.ts': 'runtime',
  'skills/files/route.ts': 'runtime',
  'skills/resolve/route.ts': 'runtime',
  'stages/route.ts': 'runtime',
  'turn-context/route.ts': 'runtime',
  'turn-decision/route.ts': 'runtime',
  'turns/outcome/route.ts': 'runtime',
  'usage/route.ts': 'runtime',

  'files/changed/route.ts': 'ingest',
  'folder-cards/route.ts': 'ingest',
  'ingest-allowance/route.ts': 'ingest',
  'oib-corpus/route.ts': 'ingest',

  'conversations/[id]/erase/route.ts': 'ops',
  'folders/[id]/purge/route.ts': 'ops',
  'health/route.ts': 'ops',
  'jobs/[jobId]/outcome/route.ts': 'ops',
  'maintenance/adopt-stored-objects/route.ts': 'ops',
  'maintenance/read-again/route.ts': 'ops',
  'maintenance/reconcile-vectors/route.ts': 'ops',
  'storage/alerts/route.ts': 'ops',
  'upload-batches/sweep/route.ts': 'ops',

  'platform-mcp-admission/route.ts': 'ingress',
  'signed/inbound-mail/route.ts': 'ingress',
}

const ROUTE_FILES = new Set(findRouteFiles(INTERNAL_DIR).map((path) => relative(INTERNAL_DIR, path).replace(/\\/g, '/')))

describe('internal routes', () => {
  it('every route.ts under app/api/internal has a category, and every category has a route.ts', () => {
    const uncategorised = [...ROUTE_FILES].filter((path) => !(path in INTERNAL_ROUTES)).sort()
    expect(
      uncategorised,
      'Route files missing from INTERNAL_ROUTES in internal-routes.spec.ts. Add each path with its category ' +
        '(runtime, ingest, ops, ingress or capability).'
    ).toEqual([])

    const missingFile = Object.keys(INTERNAL_ROUTES).filter((path) => !ROUTE_FILES.has(path)).sort()
    expect(
      missingFile,
      'INTERNAL_ROUTES names paths with no route.ts under app/api/internal. Restore the file or remove its entry ' +
        'from INTERNAL_ROUTES in internal-routes.spec.ts.'
    ).toEqual([])
  })

  it('keeps the capability routes at or under the ceiling', () => {
    const capability = Object.entries(INTERNAL_ROUTES)
      .filter(([, category]) => category === 'capability')
      .map(([path]) => path)
    expect(
      capability.length,
      'Capability routes act for a person. ADR-0221 moves capabilities to the MCP door, so the count may only shrink. ' +
        'Lower CAPABILITY_CEILING in internal-routes.spec.ts when one moves.'
    ).toBeLessThanOrEqual(CAPABILITY_CEILING)
  })

  it('every capability route calls requireVerifiedContext', () => {
    const unverified = Object.entries(INTERNAL_ROUTES)
      .filter(([path, category]) => category === 'capability' && ROUTE_FILES.has(path))
      .map(([path]) => path)
      .filter((path) => {
        const absolute = join(INTERNAL_DIR, path)
        return existsSync(absolute) && callsTo(parseSource(absolute), 'requireVerifiedContext').length === 0
      })
      .sort()
    expect(
      unverified,
      "The agent's capability routes act for a person and must verify the signed request-context envelope. " +
        'Call requireVerifiedContext in each route listed here.'
    ).toEqual([])
  })
})
