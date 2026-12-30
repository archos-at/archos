// @vitest-environment node
// @disk-inputs: app/app/**

import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { APP_ROUTE_URLS } from './app-routes'

const APP_DIR = join(process.cwd(), 'app', 'app')

const isRouteGroup = (segment: string): boolean => segment.startsWith('(') && segment.endsWith(')')

const isPrivateFolder = (segment: string): boolean => segment.startsWith('_')

const isParallelSlot = (segment: string): boolean => segment.startsWith('@')

/** Answers every address nobody serves with the missing page, so it is no place to go. */
const isCatchAll = (segment: string): boolean => segment.startsWith('[...')

const isDefaultFile = (name: string): boolean => /^default\.(tsx|ts|jsx|js)$/.test(name)

const answersAnAddress = (name: string): boolean => /^(page|route)\.(tsx|ts|jsx|js)$/.test(name)

function collectRouteUrls(dir: string, url: string, into: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (isPrivateFolder(entry.name) || isParallelSlot(entry.name) || isCatchAll(entry.name)) continue
      const nextUrl = isRouteGroup(entry.name) ? url : `${url}/${entry.name}`
      collectRouteUrls(join(dir, entry.name), nextUrl, into)
    } else if (answersAnAddress(entry.name)) {
      into.push(url)
    }
  }
}

function collectSlotParents(dir: string, into: string[]): void {
  const folders = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
  if (folders.some(({ name }) => isParallelSlot(name))) into.push(dir)
  for (const { name } of folders) collectSlotParents(join(dir, name), into)
}

describe('/app route tree', () => {
  test('resolves to exactly the checked-in URL set', () => {
    const found: string[] = []
    collectRouteUrls(APP_DIR, '/app', found)
    expect(
      [...found].sort(),
      'A page under app/app and APP_ROUTE_URLS (bff/navigation/app-routes.ts) differ: change the list in the same commit. ' +
        'A new page a person navigates to also needs a row in the rail (project-sections.ts) or in the person’s menu ' +
        '(sidebar-user-menu.tsx), or no phone reaches it.',
    ).toEqual([...APP_ROUTE_URLS].sort())
  })

  test('never emits a route-group directory into a URL', () => {
    const found: string[] = []
    collectRouteUrls(APP_DIR, '/app', found)
    expect(found.filter((url) => url.includes('(') || url.includes(')'))).toEqual([])
  })

  test('keeps a default page beside every parallel slot', () => {
    const parents: string[] = []
    collectSlotParents(APP_DIR, parents)
    expect(parents).not.toEqual([])
    expect(
      parents.filter((dir) => !readdirSync(dir).some(isDefaultFile)),
      'A catch-all in a slot also matches the pages outside its layout. Without a default page beside the slot, Next drops those pages and they answer 404.',
    ).toEqual([])
  })
})
