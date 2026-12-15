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

const CAPABILITY_CEILING = 7

type RouteKind = 'runtime' | 'ingest' | 'ops' | 'ingress' | 'capability'

const INTERNAL_ROUTES: Record<string, RouteKind> = (
  JSON.parse(readFileSync(join(INTERNAL_DIR, 'internal-routes.json'), 'utf8')) as { routes: Record<string, RouteKind> }
).routes

const ROUTE_FILES = new Set(findRouteFiles(INTERNAL_DIR).map((path) => relative(INTERNAL_DIR, path).replace(/\\/g, '/')))

describe('internal routes', () => {
  it('every route.ts under app/api/internal has a category, and every category has a route.ts', () => {
    const uncategorised = [...ROUTE_FILES].filter((path) => !(path in INTERNAL_ROUTES)).sort()
    expect(
      uncategorised,
      'Route files missing from internal-routes.json. Add each path with its category ' +
        '(runtime, ingest, ops, ingress or capability).'
    ).toEqual([])

    const missingFile = Object.keys(INTERNAL_ROUTES).filter((path) => !ROUTE_FILES.has(path)).sort()
    expect(
      missingFile,
      'internal-routes.json names paths with no route.ts under app/api/internal. Restore the file or remove its entry ' +
        'from internal-routes.json.'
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
