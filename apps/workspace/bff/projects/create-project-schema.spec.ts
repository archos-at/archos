/**
 * @vitest-environment node
 *
 * The body of `POST /api/projects`: the agent sets a project up unless the person
 * says otherwise, and every new field has its bound.
 */
import { describe, expect, it } from 'vitest'
import type { GeocodeResult } from '@/lib/geocoding/types'
import { createProjectSchema, isAgentSetup } from './create-project-schema'
import { LEGACY_AGENT_SETUP } from './legacy-project-setup'
import { renameProjectSchema } from './project-wire'

const location: GeocodeResult = {
  label: 'Hauptstraße 12, 1010 Wien',
  lat: 48.2,
  lon: 16.37,
  country: 'at',
  federalState: 'vienna',
  state: 'Wien',
  municipality: 'Wien',
  postcode: '1010',
  kind: 'address',
}

describe('createProjectSchema', () => {
  it('accepts the agent setup under its new name, and both names mean the agent', () => {
    expect(createProjectSchema.parse({ name: 'Haus', setup: 'agent' })).toEqual({ name: 'Haus', setup: 'agent' })
    expect(isAgentSetup('agent')).toBe(true)
    expect(isAgentSetup(LEGACY_AGENT_SETUP)).toBe(true)
    expect(isAgentSetup('self')).toBe(false)
    expect(isAgentSetup(undefined)).toBe(false)
  })

  it('refuses a name of spaces only, and does not count the spaces around one', () => {
    expect(createProjectSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(renameProjectSchema.safeParse({ name: '   ' }).success).toBe(false)
    expect(renameProjectSchema.parse({ name: ` ${'a'.repeat(255)} ` })).toEqual({ name: 'a'.repeat(255) })
  })

  it('still reads `bundesland` from a tab that has not reloaded (remove after one release)', () => {
    expect(createProjectSchema.parse({ name: 'Haus', bundesland: 'tirol' })).toEqual({
      name: 'Haus',
      setup: 'agent',
      federalState: 'tyrol',
    })
    expect(createProjectSchema.parse({ name: 'Haus', bundesland: 'tirol', federalState: 'vienna' })).toMatchObject({
      federalState: 'vienna',
    })
  })

  it('refuses an unknown setup, a location outside Austria, an unknown Bundesland and stray fields', () => {
    expect(createProjectSchema.safeParse({ name: 'Haus', setup: 'wizard' }).success).toBe(false)
    expect(createProjectSchema.safeParse({ name: 'Haus', location: { ...location, country: 'de' } }).success).toBe(false)
    expect(createProjectSchema.safeParse({ name: 'Haus', federalState: 'bayern' }).success).toBe(false)
    expect(createProjectSchema.safeParse({ name: 'Haus', extra: 1 }).success).toBe(false)
  })

  it('keeps the closing as before', () => {
    const body = createProjectSchema.parse({
      name: 'Alt',
      closing: { outcome: 'completed', endedOn: '2022-08', startedOn: null },
    })
    expect(body.closing).toEqual({ outcome: 'completed', endedOn: '2022-08', startedOn: null })
    expect(createProjectSchema.safeParse({ name: 'Alt', closing: { outcome: 'completed', endedOn: '2022-8', startedOn: null } }).success).toBe(false)
  })
})
