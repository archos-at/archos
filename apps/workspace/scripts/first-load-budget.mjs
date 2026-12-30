#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const UI = join(fileURLToPath(import.meta.url), '../..')
const BUDGET = join(UI, 'scripts/first-load-budget.json')
const HEADROOM = 1.03
const isMeasured = (route) => !route.startsWith('/dev/')

/** Gzipped kB of script each route loads before it can be used, from the stats `next build` leaves. */
export function firstLoadOf(routes, sizeOf) {
  return Object.fromEntries(
    routes
      .filter(({ route }) => isMeasured(route))
      .map(({ route, firstLoadChunkPaths }) => [route, Math.round(firstLoadChunkPaths.reduce((sum, chunk) => sum + sizeOf(chunk), 0) / 1000)])
      .sort(([a], [b]) => (a < b ? -1 : 1))
  )
}

export function overBudget(measured, budget) {
  return Object.entries(measured).flatMap(([route, kB]) => {
    if (!(route in budget)) return [`${route} loads ${kB} kB and has no budget yet.`]
    return kB > budget[route] ? [`${route} loads ${kB} kB, over its ${budget[route]} kB.`] : []
  })
}

export const budgetFor = (measured) => Object.fromEntries(Object.entries(measured).map(([route, kB]) => [route, Math.ceil(kB * HEADROOM)]))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sizes = new Map()
  const sizeOf = (chunk) => {
    if (!sizes.has(chunk)) sizes.set(chunk, gzipSync(readFileSync(join(UI, chunk))).length)
    return sizes.get(chunk)
  }
  const measured = firstLoadOf(JSON.parse(readFileSync(join(UI, '.next/diagnostics/route-bundle-stats.json'), 'utf8')), sizeOf)
  if (process.argv.includes('--update')) {
    writeFileSync(BUDGET, `${JSON.stringify(budgetFor(measured), null, 2)}\n`)
  } else {
    const problems = overBudget(measured, JSON.parse(readFileSync(BUDGET, 'utf8')))
    if (problems.length > 0) {
      console.error(problems.join('\n'))
      console.error(
        '\nA module that every visit loads grew. Import the one file you need instead of a feature barrel in a layout, or load what opens later with onDemand or next/dynamic.' +
          '\nIf the growth is worth it, put these lines into scripts/first-load-budget.json and say why in the pull request:\n'
      )
      const wanted = budgetFor(measured)
      for (const line of problems) {
        const route = line.slice(0, line.indexOf(' loads '))
        console.error(`  ${JSON.stringify(route)}: ${wanted[route]},`)
      }
      process.exit(1)
    }
    console.log(`First load is within budget on ${Object.keys(measured).length} routes.`)
  }
}
