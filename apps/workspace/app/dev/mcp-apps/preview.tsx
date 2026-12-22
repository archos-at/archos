'use client'

import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import type { AppViewName } from '@/lib/agent-api/catalog/app-views'
import { PRODUCT_NAME } from '@/lib/brand'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { answered, evidenceDoor, fileDoor, planDoor, pointsDoor, proposalDoor } from './fake-doors'
import { ANSWERED_ASK, COMPARE, FILE_PROPOSAL, HOST_STYLES, OPEN_POINTS, OPERATION_PROPOSAL, PROJECT_FOLDERS, READ_ONLY_PROPOSAL } from './fixtures'
import { HostFrame, type Scene } from './host-frame'

const styles = { variables: HOST_STYLES }

const LIGHT: McpUiHostContext = { theme: 'light', locale: 'en-US', styles }
const DARK: McpUiHostContext = { theme: 'dark', locale: 'en-US', styles }
const PLAIN: McpUiHostContext = { theme: 'light', locale: 'en-US' }
const GERMAN: McpUiHostContext = { theme: 'light', locale: 'de-AT', styles }

const PROJECT = { params: { id: OPERATION_PROPOSAL.projectId } }

const proposal = (label: string, hostContext: McpUiHostContext, shown: ProposedChangeView): Scene => ({
  label,
  says: `${PRODUCT_NAME} has one open proposal for this project.`,
  hostContext,
  input: { params: { id: shown.id } },
  result: answered({ proposal: shown }),
  door: () => proposalDoor(shown),
})

const plan = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: 'Three things changed between index B and index C.',
  hostContext,
  input: { params: { id: COMPARE.newer }, body: { older: COMPARE.older, page: 1 } },
  result: answered(COMPARE.result),
  door: () => planDoor(COMPARE.older),
})

const evidence = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: ANSWERED_ASK.answer.text,
  hostContext,
  input: { params: { id: ANSWERED_ASK.id } },
  result: answered(ANSWERED_ASK),
  door: () => evidenceDoor,
})

const points = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: 'Three points are still open on this project.',
  hostContext,
  input: PROJECT,
  result: answered({ marks: OPEN_POINTS, nextCursor: null }),
  door: () => pointsDoor,
})

const files = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: 'Drop the plans here and pick the folder.',
  hostContext,
  input: PROJECT,
  result: answered(PROJECT_FOLDERS),
  door: fileDoor,
  connects: true,
})

const SCENES: ReadonlyArray<readonly [AppViewName, Scene]> = [
  ['proposal-card', proposal('host theme, light', LIGHT, OPERATION_PROPOSAL)],
  ['proposal-card', proposal('host theme, dark', DARK, OPERATION_PROPOSAL)],
  ['proposal-card', proposal('no host styles', PLAIN, FILE_PROPOSAL)],
  ['proposal-card', proposal('German host', GERMAN, FILE_PROPOSAL)],
  ['proposal-card', proposal('read only', LIGHT, READ_ONLY_PROPOSAL)],
  ['plan-compare', plan('plan compare', GERMAN)],
  ['plan-compare', plan('plan compare, dark', DARK)],
  ['answer-evidence', evidence('answer evidence', GERMAN)],
  ['answer-evidence', evidence('answer evidence, dark', DARK)],
  ['open-points', points('open points', GERMAN)],
  ['open-points', points('open points, dark', DARK)],
  ['file-drop', files('file drop', GERMAN)],
  ['file-drop', files('file drop, dark', DARK)],
]

export function McpAppsPreview({ documents }: { documents: Readonly<Record<AppViewName, string>> }) {
  return (
    <main className="bg-background flex min-h-screen flex-wrap items-start gap-8 p-8">
      {SCENES.map(([view, scene]) => (
        <HostFrame key={scene.label} html={documents[view]} scene={scene} />
      ))}
    </main>
  )
}
