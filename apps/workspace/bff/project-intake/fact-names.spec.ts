// @disk-inputs: ../../packages/agent/src/agent/profile_fact_names.json, bff/project-intake/profile-fact-names.json, ../../configs/knowledge-packs/at-setup.json
/**
 * @vitest-environment node
 *
 * The fact names the agent proposes under (`project_profile_patch`) are the workspace's own:
 * written from the intake definition into the agent's package, and each one read back
 * where the workspace reads it once a person accepts it.
 */

import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { procedureFromProfile } from '@/lib/base-knowledge/time/profile-procedure'
import { doorNameOf } from '@/lib/agent-api/catalog'
import { routeNamesOf } from '@/lib/agent-api/catalog/merged-routes'
import { projectsOperations } from '@/lib/agent-api/catalog/projects'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { BUILDING_NAME_FACT, answerKeyFor } from '@/lib/project-profile/intake-building-keys'
import { answersFromProfile } from '@/lib/project-profile/intake-profile'
import { validateProfilePatchVocabulary } from '@/lib/project-profile/intake-vocabulary'
import { applyProjectProfilePatch, confirmAcceptedFacts, emptyProjectProfile } from '@/lib/project-profile/patch-engine'
import type { ProjectPrimitiveValue, ProjectProfilePatchOperation } from '@/lib/project-profile/types'
import { expectGenerated } from '@/test-utils/generated-file'
import { multiFamilyHouse } from './building-class.fixtures'
import { deriveAll } from './derivation-view'
import { profileFactNames, type FactValue, type ProfileFactName } from './fact-names'
import { factWriters, questionForKey } from './needs'
import { THREE_COUNTRIES } from './setup-countries.fixtures'

const AGENT_LIST = resolve(__dirname, '../../../../packages/agent/src/agent/profile_fact_names.json')
const WORKSPACE_LIST = resolve(__dirname, 'profile-fact-names.json')

const NAMES = profileFactNames(projectIntakeDefinitionV1)

const written = NAMES.facts.filter((fact) => !fact.derivedFrom)
const asked = written.filter((fact) => fact.name !== BUILDING_NAME_FACT)

function sample(value: FactValue): ProjectPrimitiveValue {
  switch (value.type) {
    case 'number':
      return 3
    case 'boolean':
      return true
    case 'text':
      return 'Haus am Hang'
    case 'day':
      return '2026-03-02'
    case 'one_of':
      return value.options[0]
    case 'list_of':
      return value.options
  }
}

const proposed = (facts: readonly ProfileFactName[]): ProjectProfilePatchOperation[] =>
  facts.map((fact) => ({ op: 'add', path: `/facts/${fact.key}`, value: sample(fact.value) }))

const accepted = (patch: ProjectProfilePatchOperation[]) =>
  applyProjectProfilePatch(emptyProjectProfile(), confirmAcceptedFacts(patch, '2026-12-24T09:00:00.000Z'))

const committedList = (readBy: string): string =>
  JSON.stringify(
    {
      comment: `Written by apps/workspace/bff/project-intake/fact-names.spec.ts from the intake definition (profileFactNames). Read by ${readBy}. Regenerate with \`task generate\`.`,
      ...NAMES,
    },
    null,
    2
  ) + '\n'

describe('the fact names the agent proposes under', () => {
  it('are the committed list the agent reads', () => {
    expectGenerated(AGENT_LIST, committedList('agent/profile_fact_names.py'))
  })

  it('are the committed list the workspace names a fact by, outside the intake', () => {
    expectGenerated(WORKSPACE_LIST, committedList('fact-keys.ts'))
  })

  it('name every fact the intake writes, once', () => {
    const intake = factWriters(projectIntakeDefinitionV1).flatMap((writer) => /^\/facts\/([^/]+)/.exec(writer.question.writesTo ?? '')?.[1] ?? [])
    const names = written.map((fact) => fact.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names).toEqual(expect.arrayContaining(intake))
  })

  it('give each asked fact the key the workspace reads it by, and refuse the name without its scope', () => {
    for (const fact of asked) {
      expect(questionForKey(projectIntakeDefinitionV1, fact.key)?.baseKey, fact.key).toBe(fact.name)
      if (fact.scope !== 'project') expect(questionForKey(projectIntakeDefinitionV1, fact.name), fact.name).toBeNull()
      if (fact.scope === 'zone') expect(questionForKey(projectIntakeDefinitionV1, `${fact.key.split('@').slice(0, 2).join('@')}@not_a_use`)).toBeNull()
    }
    expect(asked.map((fact) => fact.name)).toContain('escape_level_m')
  })

  it('give each a value of the shape the workspace takes, and the workspace refuses another', () => {
    expect(() => validateProfilePatchVocabulary(proposed(written))).not.toThrow()
    const zoning = written.find((fact) => fact.value.type === 'one_of')!
    expect(() => validateProfilePatchVocabulary([{ op: 'add', path: `/facts/${zoning.key}`, value: 'not_an_option' }])).toThrow()
  })

  it('are read where the intake reads them once a person accepts them', () => {
    const profile = accepted(proposed(written))
    const { answers, buildings } = answersFromProfile(profile, projectIntakeDefinitionV1)
    const [building] = buildings
    for (const writer of factWriters(projectIntakeDefinitionV1)) {
      const fact = written.find((entry) => writer.question.writesTo === `/facts/${entry.name}/value`)
      if (!fact || writer.scope === 'procedure') continue
      const zone = writer.scope === 'zone' ? fact.key.split('@')[2] : undefined
      const answerKey = writer.scope === 'project' ? writer.question.id : answerKeyFor(writer.question.id, building.id, zone)
      expect(answers[answerKey], fact.key).toBeDefined()
    }
    expect(building.name).toBe(sample(written.find((fact) => fact.name === 'building_name')!.value))
    expect(procedureFromProfile(profile.facts, NAMES.procedures[0])).toMatchObject({ filedOn: '2026-03-02', decidedOn: '2026-03-02' })
  })

  it('include the class the workspace derives, read from the facts that feed it', () => {
    const buildingClass = NAMES.facts.find((fact) => fact.derivedFrom)!
    const feeds = written.filter((fact) => buildingClass.derivedFrom!.includes(fact.name))
    expect(feeds.map((fact) => fact.name).sort()).toEqual([...buildingClass.derivedFrom!].sort())
    const place = written.filter((fact) => fact.name === 'country' || fact.name === 'federal_state')
    const patch: ProjectProfilePatchOperation[] = [
      ...place.map((fact) => ({ op: 'add' as const, path: `/facts/${fact.key}`, value: fact.name === 'country' ? 'at' : 'vienna' })),
      ...feeds.map((fact) => ({ op: 'add' as const, path: `/facts/${fact.key}`, value: multiFamilyHouse[fact.name] ?? null })),
    ]
    const [derived] = deriveAll(accepted(patch), projectIntakeDefinitionV1, { records: THREE_COUNTRIES })
    expect(derived?.value).toEqual(expect.any(Number))
    expect(derived?.inputs.map((input) => input.key).sort()).toEqual(
      feeds.filter((fact) => multiFamilyHouse[fact.name] !== undefined).map((fact) => fact.key).sort()
    )
  })

  it('send a fact only the address register writes to the operation a person sets the site with', () => {
    const route = routeNamesOf(NAMES.site.setBy.split(' ')[0])
    expect(route).toContain('project-site-set')
    expect(doorNameOf('project-site-set')).toBe(NAMES.site.setBy)
    expect(NAMES.site.register).toEqual(expect.arrayContaining(['municipality', 'site_territory']))
    for (const key of NAMES.site.register) expect(NAMES.facts.map((fact) => fact.name)).not.toContain(key)
  })

  it('are the names the profile-patch operation shows its callers', () => {
    const operation = projectsOperations.find((entry) => entry.name === 'project-profile-patch')!
    const paths = operation.examples!.flatMap((example) => (example.body as { patch: readonly { path: string }[] }).patch.map((entry) => entry.path))
    const keys = new Set(NAMES.facts.map((fact) => fact.key))
    for (const path of paths.filter((entry) => entry.startsWith('/facts/'))) expect(keys, path).toContain(path.split('/')[2])
  })
})
