#!/usr/bin/env node
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { importGraph } from './blast-radius.mjs'

const UI = 'apps/workspace'

export function modulesOf(entry, inputs) {
  const seen = new Set([entry])
  for (const file of seen) {
    for (const edge of inputs[file]?.imports ?? []) if (!edge.external) seen.add(edge.path)
  }
  return [...seen].map((file) => path.posix.join(UI, file)).sort()
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const entries = process.argv.slice(2).map((file) => path.posix.relative(UI, file))
  const inputs = await importGraph(entries)
  console.log(JSON.stringify(Object.fromEntries(entries.map((entry) => [path.posix.join(UI, entry), modulesOf(entry, inputs)]))))
}
