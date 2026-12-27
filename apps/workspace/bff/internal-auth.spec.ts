// @disk-inputs: app/**, bff/**, i18n/**, server.js, shared/**, types/**, ui/**, utils/**
/**
 * @vitest-environment node
 */

import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript-api'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ServiceUnavailableError } from '@/lib/api/errors'
import {
  FILES_CALLBACK_TOKENS,
  INTERNAL_TOKEN_HEADER,
  InternalServiceUnavailableError,
  internalServiceHeaders,
  requireInternalToken,
} from './internal-auth'
import { SOURCE_DIRS } from '@/test-utils/source-tree'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('internalServiceHeaders', () => {
  it('carries the token to an internal destination', () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
    expect(internalServiceHeaders('http://aiq-api:8000')).toEqual({ 'x-internal-token': 'secret' })
    expect(internalServiceHeaders('https://backend.example.com')).toEqual({ [INTERNAL_TOKEN_HEADER]: 'secret' })
  })

  it.each([undefined, ''])('refuses with a 503 when the token is %j, so nothing is sent', (token) => {
    vi.stubEnv('INTERNAL_API_TOKEN', token)
    let thrown: unknown
    try {
      internalServiceHeaders('http://aiq-api:8000')
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(InternalServiceUnavailableError)
    expect(thrown).toBeInstanceOf(ServiceUnavailableError)
    expect(thrown).toMatchObject({ status: 503, reason: 'token_missing' })
  })

  it('refuses to carry the token over plain HTTP to a public host', () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'secret')
    expect(() => internalServiceHeaders('http://backend.example.com')).toThrow(
      expect.objectContaining({ status: 503, reason: 'unsafe_destination' })
    )
  })
})

const UI_ROOT = path.resolve(__dirname, '..')
const PRODUCER = 'bff/internal-auth.ts'
const STRIPS_IT = new Set(['bff/proxy/ws-upgrade-headers.js'])
const HEADER = 'x-internal-token'

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return sourceFiles(full)
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name) || /\.(spec|test)\.[cm]?[jt]sx?$/.test(entry.name)) return []
    return [full]
  })
}

function headerLiterals(file: string): number {
  const text = readFileSync(file, 'utf8')
  if (!text.toLowerCase().includes(HEADER)) return 0
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  let hits = 0
  const visit = (node: ts.Node): void => {
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text.toLowerCase() === HEADER) {
      hits += 1
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return hits
}

describe('the header has one producer', () => {
  it('no file but internal-auth.ts spells the service-token header', () => {
    const files = [...SOURCE_DIRS.flatMap((dir) => sourceFiles(path.join(UI_ROOT, dir))), path.join(UI_ROOT, 'server.js')]
    const offenders = files
      .map((file) => path.relative(UI_ROOT, file).split(path.sep).join('/'))
      .filter((file) => file !== PRODUCER && !STRIPS_IT.has(file) && headerLiterals(path.join(UI_ROOT, file)) > 0)
    expect(
      offenders,
      'Send the service token with internalServiceHeaders(baseUrl) from @/lib/internal-auth; read it inbound with requireInternalToken or INTERNAL_TOKEN_HEADER.'
    ).toEqual([])
  })

  it('the scan sees the producer it exempts', () => {
    expect(headerLiterals(path.join(UI_ROOT, PRODUCER))).toBe(1)
  })
})

describe('requireInternalToken', () => {
  const shown = (token: string) => new Request('http://frontend:3000/api/internal/usage', { headers: { [INTERNAL_TOKEN_HEADER]: token } })
  const status = (token: string, tokenEnv?: Parameters<typeof requireInternalToken>[2]) =>
    requireInternalToken(shown(token), 'spec', tokenEnv)?.status ?? 200

  it('admits the file service token only where a route lists it, and the internal token there too', () => {
    vi.stubEnv('INTERNAL_API_TOKEN', 'internal')
    vi.stubEnv('FILES_CALLBACK_TOKEN', 'callback')
    expect([status('internal'), status('callback')]).toEqual([200, 403])
    expect([status('internal', FILES_CALLBACK_TOKENS), status('callback', FILES_CALLBACK_TOKENS), status('other', FILES_CALLBACK_TOKENS)]).toEqual([
      200, 200, 403,
    ])
  })

  it('serves a listed route on the one token that is set, and refuses with a 503 when none is usable', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('INTERNAL_API_TOKEN', 'internal')
    vi.stubEnv('FILES_CALLBACK_TOKEN', '')
    expect([status('internal', FILES_CALLBACK_TOKENS), status('', FILES_CALLBACK_TOKENS)]).toEqual([200, 403])
    vi.stubEnv('INTERNAL_API_TOKEN', '')
    expect(status('internal', FILES_CALLBACK_TOKENS)).toBe(503)
  })

  it.each([undefined, ''])('refuses every caller with a 503 when the token is %j', (token) => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.stubEnv('INTERNAL_API_TOKEN', token)
    expect([status('anything'), status('')]).toEqual([503, 503])
  })
})

const FILES_SERVICE_CALLS = [
  'app/api/internal/files/changed/route.ts',
  'app/api/internal/ingest-allowance/route.ts',
  'app/api/internal/llm-credential/route.ts',
  'app/api/internal/usage/route.ts',
]
const CALLBACK_LIST = 'FILES_CALLBACK_TOKENS'
const CALLBACK_ENV = 'FILES_CALLBACK_TOKEN'

function callbackSpellings(file: string): { list: number; env: number } {
  const text = readFileSync(file, 'utf8')
  const found = { list: 0, env: 0 }
  if (!text.includes(CALLBACK_ENV)) return found
  const visit = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === CALLBACK_LIST) found.list += 1
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && node.text === CALLBACK_ENV) found.env += 1
    ts.forEachChild(node, visit)
  }
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true))
  return found
}

describe('the file service token reaches only the routes the file service calls', () => {
  const files = SOURCE_DIRS.flatMap((dir) => sourceFiles(path.join(UI_ROOT, dir))).map((file) =>
    path.relative(UI_ROOT, file).split(path.sep).join('/')
  )
  const spelled = files.map((file) => ({ file, ...callbackSpellings(path.join(UI_ROOT, file)) }))

  it('no route but those the file service calls accepts FILES_CALLBACK_TOKENS', () => {
    expect(
      spelled.filter((hit) => hit.list > 0 && hit.file !== PRODUCER).map((hit) => hit.file).sort(),
      'FILES_CALLBACK_TOKEN is the files pod credential. Add a route here only when apps/files calls it.'
    ).toEqual(FILES_SERVICE_CALLS)
  })

  it('no file but internal-auth.ts names FILES_CALLBACK_TOKEN', () => {
    expect(spelled.filter((hit) => hit.env > 0).map((hit) => hit.file)).toEqual([PRODUCER])
  })
})
