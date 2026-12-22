// @disk-inputs: tests/fixtures/workspace/office.json, tests/fixtures/workspace/rendered.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { PRODUCT_NAME } from '@/lib/brand'
import { openModelText } from './open-model-help'
import { MAX_MODEL_CHANGE_CHARS, MAX_WORKSPACE_PROPOSALS, MODEL_CHANGES_HEADER, type WorkspaceFacts, renderWorkspaceBlock } from './workspace-block'

const DIR = join(process.cwd(), 'tests/fixtures/workspace')

interface FixtureOffice {
  current: string
  projects: { id: string; name: string; status: string }[]
  reads: { 'inbox-list': { items: { read: boolean }[] } }
}

function render(): string {
  const office = JSON.parse(readFileSync(join(DIR, 'office.json'), 'utf8')) as FixtureOffice
  const project = office.projects.find((candidate) => candidate.id === office.current)
  if (!project) throw new Error('office.json names a current project it does not hold')
  const facts: WorkspaceFacts = {
    organizationRole: 'admin',
    projectRole: 'project-admin',
    project,
    conversation: { id: '{conversation}', workspaceRead: 'all' },
    inboxWaiting: office.reads['inbox-list'].items.filter((item) => !item.read).length,
    activeRuns: 0,
    proposals: [],
    proposalsTruncated: false,
    cadStanding: { switchedOn: true, systems: ['windows', 'macos'], computers: [] },
  }
  const workspace = renderWorkspaceBlock(facts)
  const withOne = renderWorkspaceBlock({
    ...facts,
    proposals: [{ id: '{id}', kind: 'operation', status: 'proposed', summary: '{summary}' }],
  }).split('\n')
  const proposed = withOne.findIndex((line) => line.includes('{summary}'))
  const withModel = renderWorkspaceBlock({ ...facts, openModels: [{ name: '{model}', linked: true, selected: 0 }] }).split('\n')
  const at = withModel.findIndex((line) => line.includes('{model}'))
  const fixture = {
    comment:
      'Written by bff/turn-context/workspace-block.fixture.spec.ts from office.json; served by ' +
      'evals/turn_census/fixture_workspace.py. Regenerate with `task generate`.',
    workspace,
    proposalsHeader: withOne[proposed - 1],
    proposalLine: withOne[proposed],
    openModelLine: withModel[at],
    oneCallChangesIt: withModel[at + 1],
    modelChangesHeader: MODEL_CHANGES_HEADER,
    openModelHelp: openModelText('Show, then speak.'),
    largestWorkspaceChars: renderWorkspaceBlock({
      ...facts,
      proposals: many(MAX_WORKSPACE_PROPOSALS).map((id) => ({ id, kind: 'operation', status: 'proposed', summary: 'x'.repeat(500) })),
      openModels: [{ name: 'x'.repeat(100), linked: true, selected: 1, overview }],
      modelChanges: many(MAX_WORKSPACE_PROPOSALS).map((fact) => fact.repeat(MAX_MODEL_CHANGE_CHARS)),
    }).length,
  }
  return `${JSON.stringify(fixture, null, 1).replaceAll(PRODUCT_NAME, '{productName}')}\n`
}

const many = (count: number): string[] => Array.from({ length: count }, (_, at) => `${at} ${'x'.repeat(60)}`)

const overview = {
  stories: many(40).map((name, index) => ({ index, name })),
  composites: many(500),
  compositeThicknesses: Object.fromEntries(many(500).map((name) => [name, 0.4275])),
  compositeLayers: Object.fromEntries(many(80).map((name) => [name, [{ name: 'Ziegel', thickness: 0.4275 }]])),
  layers: many(500).map((name) => ({ name, elements: 1 })),
  zoneCategories: many(500),
  choices: { Category_Position: many(500), Category_RenovationStatus: many(500), Category_StructuralFunction: many(500) },
}

describe('the workspace eval’s WORKSPACE block', () => {
  it('is what the production renderer writes for the fixture office', () => {
    const rendered = render()
    expectGenerated(join(DIR, 'rendered.json'), rendered)
  })
})
