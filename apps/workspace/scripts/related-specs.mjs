#!/usr/bin/env node
// The specs a pull request's changes reach (`task workspace:test:related`): the named specs, and every
// spec whose esbuild import graph reaches a named file. A mocked module counts, so it selects a little
// more than it must, never less: `node scripts/related-specs.mjs <path in apps/workspace>...`
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { importGraph, importersOf, specFiles } from './blast-radius.mjs'

export const SPEC = /\.(spec|test)\.(tsx?|mjs)$/

export function specsReaching(inputs, files) {
  const importers = importersOf(inputs)
  const seen = new Set(files)
  const queue = [...files]
  while (queue.length) {
    for (const importer of importers.get(queue.pop()) ?? []) {
      if (!seen.has(importer)) {
        seen.add(importer)
        queue.push(importer)
      }
    }
  }
  return [...seen].filter((file) => SPEC.test(file)).sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const among = args[0] === '--changed'
  const files = among ? JSON.parse(args[1]) : args
  const specs = among ? args.slice(2).filter((spec) => existsSync(spec)) : specFiles()
  const known = new Set(specs)
  const related = specsReaching(await importGraph(specs), files)
  console.log(related.filter((file) => known.has(file)).join('\n'))
}
