/**
 * @vitest-environment node
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP_VIEWS } from '@/lib/agent-api/catalog/app-views'

const VIEW_FILES = APP_VIEWS.map((view) => view.file)
const MAX_VIEW_BYTES = 2 * 1024 * 1024

let dir = ''
const documents = new Map<string, string>()

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-app-views-'))
  execFileSync('bun', ['scripts/build-mcp-app-views.ts', '--out', dir], { cwd: process.cwd(), stdio: 'pipe' })
  for (const file of VIEW_FILES) documents.set(file, readFileSync(join(dir, file), 'utf8'))
}, 120_000)

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe.each(VIEW_FILES)('the view document %s', (file) => {
  it('is one HTML5 document with its script and styles inline, under 2 MiB', () => {
    const html = documents.get(file) ?? ''
    expect(Buffer.byteLength(html)).toBeLessThan(MAX_VIEW_BYTES)
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<div id="root"></div>')
    expect(html.match(/<script type="module">/g)).toHaveLength(1)
    expect(html.match(/<style>/g)).toHaveLength(1)
  })

  it('loads nothing from anywhere: no external script, stylesheet, frame or base', () => {
    const html = documents.get(file) ?? ''
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link[^>]+href=/i)
    expect(html).not.toMatch(/<iframe|<base\s/i)
    expect(html).not.toMatch(/@import\s+url\(\s*['"]?https?:/i)
  })

  it('carries no deployment secret or origin: it is the same document for every office', () => {
    const html = documents.get(file) ?? ''
    expect(html).not.toMatch(/process\.env\.[A-Z]/)
    expect(html).not.toMatch(/INTERNAL_API_TOKEN|WORKOS_API_KEY|sk_(live|test)_/)
    expect(html).not.toMatch(/https:\/\/app\.piloti\.at/)
  })
})
