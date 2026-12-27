/**
 * @vitest-environment node
 */

import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { APP_VIEWS } from '@/lib/agent-api/catalog/app-views'

let dir = ''
const read = (view: { file: string }) => readFileSync(join(dir, view.file), 'utf8')

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'mcp-app-views-'))
  execFileSync('bun', ['scripts/build-mcp-app-views.ts', '--out', dir], { cwd: process.cwd(), stdio: 'pipe' })
}, 120_000)

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe.each(APP_VIEWS.map((view) => [view.name, view] as const))('the %s document', (_name, view) => {
  let html = ''
  beforeAll(() => {
    html = read(view)
  })

  it('is one HTML5 document with its script and styles inline', () => {
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('<div id="root"></div>')
    expect(html.match(/<script type="module">/g)).toHaveLength(1)
    expect(html.match(/<style>/g)).toHaveLength(1)
  })

  it('loads nothing from anywhere: no external script, stylesheet, frame or base', () => {
    expect(html).not.toMatch(/<script[^>]+src=/i)
    expect(html).not.toMatch(/<link[^>]+href=/i)
    expect(html).not.toMatch(/<iframe|<base\s/i)
    expect(html).not.toMatch(/@import\s+url\(\s*['"]?https?:/i)
  })

  it('draws no form: a host’s sandbox may omit allow-forms, and then a submit does nothing', () => {
    expect(html).not.toMatch(/\(["'`]form["'`],\{/)
  })

  it('carries no deployment secret or origin: it is the same document for every office', () => {
    expect(html).not.toMatch(/process\.env\.[A-Z]/)
    expect(html).not.toMatch(/INTERNAL_API_TOKEN|WORKOS_API_KEY|sk_(live|test)_/)
    expect(html).not.toMatch(/https:\/\/app\.piloti\.at/)
  })

  it('leaves out what only works inside the office: the PDF viewer, analytics and the chat’s stores', () => {
    expect(html).not.toMatch(/pdfjs|GlobalWorkerOptions|posthog/i)
    expect(html).not.toContain('setComposerPrefill')
  })
})
