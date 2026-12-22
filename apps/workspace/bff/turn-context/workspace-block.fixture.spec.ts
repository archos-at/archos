// @disk-inputs: tests/fixtures/workspace/office.json, tests/fixtures/workspace/rendered.json
/**
 * @vitest-environment node
 */

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { MODEL_CHANGES_HEADER, type WorkspaceFacts, renderWorkspaceBlock } from './workspace-block'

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
  }
  const workspace = renderWorkspaceBlock(facts)
  const withOne = renderWorkspaceBlock({
    ...facts,
    proposals: [{ id: '{id}', kind: 'operation', status: 'proposed', summary: '{summary}' }],
  }).split('\n')
  const fixture = {
    comment:
      'Written by bff/turn-context/workspace-block.fixture.spec.ts from office.json; served by ' +
      'evals/turn_census/fixture_workspace.py. Regenerate with `task generate`.',
    workspace,
    proposalsHeader: withOne.at(-2),
    proposalLine: withOne.at(-1),
    openModelLine: renderWorkspaceBlock({ ...facts, openModels: [{ name: '{model}', linked: true, selected: 0 }] })
      .split('\n')
      .find((line) => line.includes('{model}')),
    modelChangesHeader: MODEL_CHANGES_HEADER,
  }
  return `${JSON.stringify(fixture, null, 1)}\n`
}

describe('the workspace eval’s WORKSPACE block', () => {
  it('is what the production renderer writes for the fixture office', () => {
    const rendered = render()
    expectGenerated(join(DIR, 'rendered.json'), rendered)
  })
})
