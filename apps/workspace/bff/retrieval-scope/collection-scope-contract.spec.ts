// @disk-inputs: ../../tests/fixtures/collection_scope/scope_header.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { describe, expect, test } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { encodeCollectionScopeHeader } from './collection-scope-request'
import type { ScopedCollection } from './collection-scope'

const HERE = dirname(fileURLToPath(import.meta.url))
const FIXTURE = resolve(HERE, '../../../../tests/fixtures/collection_scope/scope_header.json')

interface ScopeCase {
  name: string
  emittedByBff: boolean
  entries: Array<ScopedCollection | string>
  parsed: Array<{ collection: string; shelf: string | null }>
  header: string
}

const contract = JSON.parse(readFileSync(FIXTURE, 'utf-8')) as {
  header_name: string
  cases: ScopeCase[]
}

describe('X-Collection-Scope — the shape the agent decodes', () => {
  test('the encoded copies are what the entries encode to: edit the entries, never a header', () => {
    const cases = contract.cases.map((scopeCase) => ({
      ...scopeCase,
      header: scopeCase.emittedByBff
        ? encodeCollectionScopeHeader(scopeCase.entries as ScopedCollection[])
        : Buffer.from(JSON.stringify(scopeCase.entries), 'utf-8').toString('base64url'),
    }))
    expectGenerated(FIXTURE, `${JSON.stringify({ ...contract, cases }, null, 2)}\n`)
  })

  test('an unattributable collection omits the shelf rather than defaulting it', () => {
    const encoded = encodeCollectionScopeHeader([{ collection: 'some_custom_corpus' }])
    const [entry] = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as Array<
      Record<string, unknown>
    >

    expect(Object.keys(entry)).toEqual(['collection'])
  })

  test('a session collection is its own shelf, not project', () => {
    const encoded = encodeCollectionScopeHeader([{ collection: 's_conv_abc', shelf: 'session' }])
    const [entry] = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf-8')) as Array<
      Record<string, unknown>
    >

    expect(entry.shelf).toBe('session')
  })

  test('the fixture covers every shelf, so a new one cannot be added silently', () => {
    const shelves = new Set(
      contract.cases
        .flatMap((scopeCase) => scopeCase.parsed)
        .map((entry) => entry.shelf)
        .filter((shelf): shelf is string => shelf !== null)
    )

    expect([...shelves].sort()).toEqual(['base', 'office_shelf', 'personal', 'project', 'session'])
  })
})
