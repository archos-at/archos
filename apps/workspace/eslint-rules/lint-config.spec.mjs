/**
 * The lint CONFIG, run end to end: every guarded rule still fires where it is
 * meant to, through the real `.oxlintrc.json` and the real oxlint binary.
 *
 * The rule specs beside this file test each rule module on its own. They cannot
 * see the two ways a guard goes quiet without anyone noticing: the config stops
 * switching the rule on for the paths it guards (a glob typo, an override that
 * lands after the one that switched it off), or the JS plugin stops loading or
 * resolving bindings after an oxlint upgrade — JS plugins are alpha and not
 * under semver. Either way `bun run lint` stays green, and green is the
 * failure. So this lints one planted violation per guard, at the path the
 * guard covers, and fails if any of them comes back clean.
 *
 * The fixtures live in a temporary copy of the layout (`app/…`,
 * `bff/…`, `tests/…`) rather than in the tree, because a planted violation
 * in the source directories would fail the real lint run.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { after, before } from 'node:test'
import { describe, it } from './rule-tester.mjs'

import { PRE_EXISTING_DB_IMPORTERS } from './route-db-access-allowlist.mjs'

const UI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OXLINT = path.join(UI, 'node_modules', 'oxlint', 'bin', 'oxlint')

const FIXTURES = {
  'app/canary/page.tsx': [
    "'use client'",
    "import { useEffect, useState } from 'react'",
    "import { getUserSession } from '@/lib/auth/session'",
    'export async function unscoped() { return getUserSession() }',
    'export const anything: any = 1',
    'export default function Page({ flag, id }: { flag: boolean; id: string }) {',
    '  if (flag) { const [x] = useState(0); void x }',
    '  useEffect(() => { void id }, [])',
    '  return <div className="transition-all"><img src="/x.png" alt="" /><input className="focus-visible:ring-2" /><button className="size-7 outline-none" /></div>',
    '}',
  ].join('\n'),
  'bff/canary.ts': [
    "import { getCached } from '@/lib/cache'",
    'export const load = (projectId: string) => getCached(`digest:${projectId}`, 1000, async () => 1)',
    'export const rollback = (tx: { rollback(): void }) => tx.rollback()',
    "export const isDuplicate = (error: { code: string }) => error.code === '23505'",
    'export const text = (page: { getTextContent(): void }) => page.getTextContent()',
    "export const redis = require('ioredis')",
    "import { eq, not, sql } from 'drizzle-orm'",
    'export const newest = sql<Date | null>`max(${table.createdAt})`',
    'export const seen = eq(table.claimedAt, date)',
    'export const hidden = not(newest)',
    'export const hold = () => tx.execute(sql`SAVEPOINT hold`)',
    'export const some = sql`id = ANY(${ids}::uuid[])`',
    "import { unzipSync } from 'fflate'",
    'export const unpack = unzipSync',
  ].join('\n'),
  'ui/canary-store.ts': [
    'export const useOpen = () => useChatStore((s) => s.currentConversation)',
    'export const useOpenId = () => useChatStore((s) => s.currentConversation?.id)',
    "export const drop = (id: string) => fetch(`/api/documents/${id}`, { method: 'DELETE' })",
    "export const file = (body: FormData) => fetch('/api/documents/upload', { method: 'POST', body })",
    "export const read = (id: string) => fetch(`/api/documents/${id}`)",
    "export const compare = (id: string) => fetch(`/api/documents/${id}/revision-compare`, { method: 'POST' })",
  ].join('\n'),
  'bff/canary.spec.ts': [
    "import { getCached } from '@/lib/cache'",
    'export const load = (projectId: string) => getCached(`digest:${projectId}`, 1000, async () => 1)',
    "export const isDuplicate = (error: { code: string }) => error.code === '23505'",
  ].join('\n'),
  'app/api/canary/route.ts': [
    "import { db } from '@/lib/db'",
    "import type { Users } from '@/lib/db/schema'",
    "import { withTenant } from '@/lib/db/tenant-context'",
    'export const handle = [db, withTenant] as unknown as Users',
  ].join('\n'),
  'app/api/internal/usage/route.ts': "import { db } from '@/lib/db'\nexport const handle = db",
  'ui/features/cards/components/card-kit.tsx': "export const size = 'text-sm'",
  'ui/canary-arrival.tsx': 'export const Note = ({ error }) => <div>{error && <p role="alert">{error}</p>}</div>',
  'ui/canary-layout.tsx': [
    "import { useIsMobile } from '@/hooks/use-is-mobile'",
    'export function Register() {',
    '  const isMobile = useIsMobile()',
    '  return isMobile ? <ul /> : <table />',
    '}',
  ].join('\n'),
  'ui/canary-pdf.ts': "export const pdfjs = () => import('pdfjs-dist/legacy/build/pdf.mjs')",
  'tests/canary.test.ts': 'export const fixture: any = {}',
  'ui/canary-clock.spec.ts': [
    "import { expect } from 'vitest'",
    'const started = performance.now()',
    'expect(performance.now() - started).toBeLessThan(40)',
    'const elapsed = Date.now() - started',
    'expect(elapsed).toBeLessThan(40)',
    'expect(Date.now() - started).toBeGreaterThanOrEqual(40)',
    'expect(Math.abs(started)).toBeLessThan(40)',
  ].join('\n'),
  'bff/canary-repository.ts': "import { projects } from '@/lib/db/schema'\nexport const table = projects",
  'ui/canary-icon.ts': "import { Sparkles } from 'lucide-react'\nexport const icon = Sparkles",
  'bff/canary-table.ts': "import { projects } from '@/lib/db/schema/projects'\nexport const table = projects",
}

/** [file, rule] pairs that MUST be reported. */
const EXPECTED = [
  ['app/canary/page.tsx', 'grid(require-tenant-scope)'],
  ['app/canary/page.tsx', 'typescript(no-explicit-any)'],
  ['app/canary/page.tsx', 'react-hooks(rules-of-hooks)'],
  ['app/canary/page.tsx', 'react-hooks(exhaustive-deps)'],
  ['app/canary/page.tsx', 'grid(motion-vocabulary)'],
  ['app/canary/page.tsx', 'next(no-img-element)'],
  ['app/canary/page.tsx', 'grid(field-focus-inside)'],
  ['app/canary/page.tsx', 'grid(dead-class)'],
  ['app/canary/page.tsx', 'grid(touch-target)'],
  ['app/canary/page.tsx', 'grid(click-label)'],
  ['bff/canary.ts', 'grid(require-tenant-cache-key)'],
  ['bff/canary.ts', 'grid(no-restricted-syntax)'],
  ['bff/canary.ts', 'grid(sql-parameters)'],
  ['app/api/canary/route.ts', 'eslint(no-restricted-imports)'],
  ['bff/canary-repository.ts', 'eslint(no-restricted-imports)'],
  ['ui/features/cards/components/card-kit.tsx', 'grid(card-type-scale)'],
  ['ui/canary-arrival.tsx', 'grid(arrival-place)'],
  ['ui/canary-layout.tsx', 'grid(layout-before-paint)'],
  ['ui/canary-store.ts', 'grid(no-restricted-syntax)'],
  ['ui/canary-pdf.ts', 'grid(no-restricted-browser-syntax)'],
  ['tests/canary.test.ts', 'typescript(no-explicit-any)'],
  ['ui/canary-icon.ts', 'grid(no-sparkle-icon)'],
]

let workdir
let findings

before(() => {
  workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'lint-canary-'))
  fs.copyFileSync(path.join(UI, '.oxlintrc.json'), path.join(workdir, '.oxlintrc.json'))
  fs.symlinkSync(path.join(UI, 'eslint-rules'), path.join(workdir, 'eslint-rules'))
  for (const [file, source] of Object.entries(FIXTURES)) {
    fs.mkdirSync(path.dirname(path.join(workdir, file)), { recursive: true })
    fs.writeFileSync(path.join(workdir, file), `${source}\n`)
  }

  let stdout
  try {
    stdout = execFileSync(process.execPath, [OXLINT, '-c', '.oxlintrc.json', '-f', 'json', 'app', 'bff', 'ui', 'tests'], {
      cwd: workdir,
      encoding: 'utf8',
    })
  } catch (error) {
    stdout = error.stdout
  }
  findings = JSON.parse(stdout).diagnostics.map((d) => [d.filename, d.code])
}, { timeout: 60_000 })

after(() => {
  if (workdir) fs.rmSync(workdir, { recursive: true, force: true })
})

describe('.oxlintrc.json', () => {
  for (const [file, rule] of EXPECTED) {
    it(`${file} reports ${rule}`, () => {
      assert.ok(findings.some(([f, r]) => f === file && r === rule), `no ${rule} in ${file}`)
    })
  }

  it('reports each restricted selector once', () => {
    const restricted = findings.filter(([f, r]) => f === 'bff/canary.ts' && r === 'grid(no-restricted-syntax)')
    assert.equal(restricted.length, 9)
  })

  it('reports holding the open conversation and a document changed behind its caches, and neither reads', () => {
    const restricted = findings.filter(([f, r]) => f === 'ui/canary-store.ts' && r === 'grid(no-restricted-syntax)')
    assert.equal(restricted.length, 3)
  })

  it('reports a time limit and a measured duration in a spec, never a lower bound', () => {
    const limits = findings.filter(([f, r]) => f === 'ui/canary-clock.spec.ts' && r === 'grid(no-restricted-syntax)')
    assert.equal(limits.length, 2)
  })

  it('reports only the value import from the db in a route, and the schema barrel outside one', () => {
    const imports = findings.filter(([f, r]) => r === 'eslint(no-restricted-imports)')
    assert.deepEqual(imports.sort(), [
      ['app/api/canary/route.ts', 'eslint(no-restricted-imports)'],
      ['bff/canary-repository.ts', 'eslint(no-restricted-imports)'],
    ])
  })

  it('exempts exactly the files PRE_EXISTING_DB_IMPORTERS lists', () => {
    const { overrides } = JSON.parse(
      execFileSync(process.execPath, [OXLINT, '-c', path.join(UI, '.oxlintrc.json'), '--print-config'], { encoding: 'utf8' }),
    )
    const exempt = overrides.filter(
      (o) => o.rules?.['no-restricted-imports'] === 'allow' && !o.files.some((f) => f.includes('spec')),
    )
    assert.deepEqual(exempt.flatMap((o) => o.files), PRE_EXISTING_DB_IMPORTERS)
  })

  it('leaves specs out of the tenant-boundary and restricted-syntax rules', () => {
    assert.deepEqual(findings.filter(([file]) => file === 'bff/canary.spec.ts'), [])
  })
})
