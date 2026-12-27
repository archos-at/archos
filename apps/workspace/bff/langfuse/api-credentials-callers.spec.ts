// @disk-inputs: app/**, bff/**, i18n/**, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { basename, dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import * as traceClient from '../../workers/langfuse-traces.js'
import { exportedNames, importsOf, nodesOf, parseSource, productionSources, sourcesNaming, ts } from '@/test-utils/source-ast'
import { srcPath } from '@/test-utils/source-tree'

const UI = process.cwd()
const SCHEDULED_TASKS = 'schedulingTasks'
const INDEX_FILE = /(^|\/)index\.[cm]?[jt]sx?$/
const SCRIPT_EXTENSION = /\.[cm]?[jt]sx?$/

const CLIENT_FUNCTIONS = new Set(
  Object.entries(traceClient)
    .filter(([, value]) => typeof value === 'function')
    .map(([name]) => name),
)

function moduleOf(path: string): string {
  return path.replace(SCRIPT_EXTENSION, '').replace(/\/index$/, '')
}

function target(importer: string, specifier: string): string | undefined {
  if (specifier.startsWith('@/')) return moduleOf(relative(UI, srcPath(specifier.slice(2))).replace(/\\/g, '/'))
  if (specifier.startsWith('.')) return moduleOf(join(dirname(importer), specifier).replace(/\\/g, '/'))
  return undefined
}

function reachesForTheClient(source: ts.SourceFile): boolean {
  return nodesOf(source, ts.isIdentifier).some((identifier) => CLIENT_FUNCTIONS.has(identifier.text))
}

function importersOf(path: string): string[] {
  const imported = moduleOf(path)
  const mayImport = INDEX_FILE.test(path) ? productionSources() : sourcesNaming([basename(imported)])
  return mayImport.filter((importer) => importsOf(parseSource(importer)).some((edge) => target(importer, edge.specifier) === imported))
}

describe("Langfuse's API credentials", () => {
  const scheduler = sourcesNaming([SCHEDULED_TASKS]).filter((path) => exportedNames(parseSource(path)).includes(SCHEDULED_TASKS))
  const callers = sourcesNaming([...CLIENT_FUNCTIONS]).filter((path) => reachesForTheClient(parseSource(path)))

  it('are read by a trace client the BFF can reach for', () => {
    expect(CLIENT_FUNCTIONS.size).toBeGreaterThan(0)
    expect(scheduler).toHaveLength(1)
    expect(callers).not.toEqual([])
  })

  it("are not reached for by the BFF's own code, outside the sweeps only the scheduler in bff-jobs runs", () => {
    const outside = callers.filter((path) => {
      const importers = importersOf(path)
      return importers.length === 0 || importers.some((importer) => !scheduler.includes(importer))
    })
    expect(outside, 'The trace client erases nothing outside the purger and bff-jobs, which alone hold the keys').toEqual([])
  })
})
