'use client'

import { useMemo } from 'react'
import type { McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge'
import type { AppViewName } from '@/lib/agent-api/catalog/app-views'
import { PRODUCT_NAME } from '@/lib/brand'
import type { MeasureResponse } from '@/lib/drawing-tape/wire'
import type { ProposedChangeView } from '@/lib/proposals/types'
import { answered, evidenceDoor, fileDoor, measureDoor, modelDoor, planDoor, pointsDoor, proposalDoor, siteDoor } from './fake-doors'
import { checkedHouse, HOUSE_MODEL, roomsOfHouse, type DrawnHouse } from './house-model'
import { ANSWERED_ASK, CHECKED_ANSWER, COMPARE, FILE_PROPOSAL, HOST_STYLES, OPEN_ISSUES, OPEN_POINTS, OPERATION_PROPOSAL, PROJECT_FOLDERS, READ_ONLY_PROPOSAL } from './fixtures'
import { HostFrame, type Scene } from './host-frame'
import { measuredSite } from './site'
import { MEASURED_ROOMS, MEASURED_WIDTH } from './measured-plan'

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

const measured = (label: string, hostContext: McpUiHostContext, result: MeasureResponse): Scene => ({
  label,
  says: 'Measured on the first floor plan, index C.',
  hostContext,
  input: { params: { id: COMPARE.newer }, body: { page: 1 } },
  result: answered(result),
  door: () => measureDoor,
})

const site = (label: string, hostContext: McpUiHostContext, input: Record<string, unknown>): Scene => ({
  label,
  says: 'This is what remains to build on with three metres to every side.',
  hostContext,
  input,
  result: measuredSite(input),
  door: () => siteDoor,
})

const BUILDABLE = { operation: 'buildable', document: 'Katasterauszug.dxf', parcel: '123/4', setback_m: 3, coverage_limit: 0.4, density_limit: 1.2 }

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
  says: 'Four points are still open on this project.',
  hostContext,
  input: PROJECT,
  result: answered({ marks: OPEN_POINTS, issues: OPEN_ISSUES, nextCursor: null }),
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

const checked = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: 'I checked the quotes against your documents.',
  hostContext,
  input: {},
  result: answered(CHECKED_ANSWER),
  door: () => evidenceDoor,
})

const model = (label: string, hostContext: McpUiHostContext, house: DrawnHouse, result: Record<string, unknown>): Scene => ({
  label,
  says: 'Here is where it is in the building.',
  hostContext,
  input: { params: { modelId: HOUSE_MODEL.id } },
  result: answered(result),
  door: () => modelDoor(house),
})

const modelScenes = (house: DrawnHouse): Array<readonly [AppViewName, Scene]> => [
  ['model-view', model('model check', GERMAN, house, checkedHouse(house))],
  ['model-view', model('model check, dark', DARK, house, checkedHouse(house))],
  ['model-view', model('model rooms', GERMAN, house, roomsOfHouse(house))],
]

const QUESTIONS = {
  questions: [
    {
      header: 'Präsentation',
      question: 'Für wen ist die Präsentation?',
      options: [
        { label: 'Bauherrin', description: 'Entscheidet am Montag über die Fassade, also wenig Technik.', recommended: true },
        { label: 'Gemeinderat', description: 'Lage, Nutzen für den Ort und Verkehr zuerst.' },
        { label: 'Fachplaner', description: 'Details, Maße und offene Punkte.' },
      ],
    },
    { header: 'Inhalt', question: 'Was soll hinein?', multi_select: true, options: [{ label: 'Varianten' }, { label: 'Kosten' }, { label: 'Terminplan' }] },
    { header: 'Ziel', question: 'Was soll am Ende entschieden sein?', options: [] },
  ],
}

const asked = (label: string, hostContext: McpUiHostContext): Scene => ({
  label,
  says: 'Bevor ich anfange, drei kurze Fragen.',
  hostContext,
  input: QUESTIONS,
  result: { content: [] },
  door: () => pointsDoor,
})

const SCENES: ReadonlyArray<readonly [AppViewName, Scene]> = [
  ['proposal-card', proposal('host theme, light', LIGHT, OPERATION_PROPOSAL)],
  ['proposal-card', proposal('host theme, dark', DARK, OPERATION_PROPOSAL)],
  ['proposal-card', proposal('no host styles', PLAIN, FILE_PROPOSAL)],
  ['proposal-card', proposal('German host', GERMAN, FILE_PROPOSAL)],
  ['proposal-card', proposal('read only', LIGHT, READ_ONLY_PROPOSAL)],
  ['plan-compare', plan('plan compare', GERMAN)],
  ['plan-compare', plan('plan compare, dark', DARK)],
  ['plan-measure', measured('measured rooms', GERMAN, MEASURED_ROOMS)],
  ['plan-measure', measured('measured rooms, dark', DARK, MEASURED_ROOMS)],
  ['plan-measure', measured('measured width', GERMAN, MEASURED_WIDTH)],
  ['site-plan', site('site buildable', GERMAN, BUILDABLE)],
  ['site-plan', site('site buildable, dark', DARK, BUILDABLE)],
  ['site-plan', site('site parcels', GERMAN, { operation: 'parcels' })],
  ['answer-evidence', evidence('answer evidence', GERMAN)],
  ['answer-evidence', evidence('answer evidence, dark', DARK)],
  ['answer-evidence', checked('checked answer', GERMAN)],
  ['open-points', points('open points', GERMAN)],
  ['open-points', points('open points, dark', DARK)],
  ['question-card', asked('question', GERMAN)],
  ['question-card', asked('question, dark', DARK)],
  ['file-drop', files('file drop', GERMAN)],
  ['file-drop', files('file drop, dark', DARK)],
]

export function McpAppsPreview({ documents, house }: { documents: Readonly<Record<AppViewName, string>>; house: DrawnHouse }) {
  const scenes = useMemo(() => [...SCENES, ...modelScenes(house)], [house])
  return (
    <main className="bg-background flex min-h-screen flex-wrap items-start gap-8 p-8">
      {scenes.map(([view, scene]) => (
        <HostFrame key={scene.label} html={documents[view]} scene={scene} />
      ))}
    </main>
  )
}
