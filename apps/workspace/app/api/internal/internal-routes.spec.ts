// @disk-inputs: app/api/internal/**
/**
 * @vitest-environment node
 */

import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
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

type RouteKind = 'runtime' | 'ingest' | 'ops' | 'ingress'

const KINDS: readonly RouteKind[] = ['runtime', 'ingest', 'ops', 'ingress']

type RouteEntry = RouteKind | { kind: RouteKind; reason: string }

const INTERNAL_ROUTES: Record<string, RouteEntry> = (
  JSON.parse(readFileSync(join(INTERNAL_DIR, 'internal-routes.json'), 'utf8')) as { routes: Record<string, RouteEntry> }
).routes

const kindOf = (entry: RouteEntry): string => (typeof entry === 'string' ? entry : entry.kind)

const REASONED = Object.entries(INTERNAL_ROUTES).filter(
  (pair): pair is [string, { kind: RouteKind; reason: string }] => typeof pair[1] !== 'string',
)

const ROUTE_FILES = new Set(findRouteFiles(INTERNAL_DIR).map((path) => relative(INTERNAL_DIR, path).replace(/\\/g, '/')))

describe('internal routes', () => {
  it('every route.ts under app/api/internal has a category, and every category has a route.ts', () => {
    const uncategorised = [...ROUTE_FILES].filter((path) => !(path in INTERNAL_ROUTES)).sort()
    expect(
      uncategorised,
      'Route files missing from internal-routes.json. Add each path with its category ' +
        '(runtime, ingest, ops or ingress).'
    ).toEqual([])

    const missingFile = Object.keys(INTERNAL_ROUTES).filter((path) => !ROUTE_FILES.has(path)).sort()
    expect(
      missingFile,
      'internal-routes.json names paths with no route.ts under app/api/internal. Restore the file or remove its entry ' +
        'from internal-routes.json.'
    ).toEqual([])
  })

  it('names a runtime kind for every route, and none is a capability a person has (ADR-0221)', () => {
    const unknown = Object.entries(INTERNAL_ROUTES)
      .filter(([, entry]) => !(KINDS as readonly string[]).includes(kindOf(entry)))
      .map(([path, entry]) => `${path}: ${kindOf(entry)}`)
    expect(
      unknown,
      'An internal route is runtime plumbing. A capability a person has is a catalog operation the agent reaches through ' +
        'the door (/api/mcp); move it there and delete the route.'
    ).toEqual([])
  })

  it('says why each runtime route that reads for the turn is not a door operation, and verifies the turn', () => {
    expect(REASONED.length, 'the walk below is not vacuous').toBeGreaterThan(0)
    for (const [path, { kind, reason }] of REASONED) {
      expect(kind, path).toBe('runtime')
      expect(reason.trim().length, `${path} needs the reason it is not a door operation`).toBeGreaterThan(80)
      const absolute = join(INTERNAL_DIR, path)
      expect(
        existsSync(absolute) && callsTo(parseSource(absolute), 'requireVerifiedContext').length > 0,
        `${path} reads for a person's turn and must verify the signed request-context envelope (requireVerifiedContext)`
      ).toBe(true)
    }
  })
})
