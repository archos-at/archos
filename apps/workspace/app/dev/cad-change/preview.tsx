'use client'

import { useMemo, type JSX, type ReactNode } from 'react'
import { ProposalTransportProvider } from '@/features/cards/hooks/proposal-transport'
import { OperationProposalReceipt } from '@/features/cards/components/operation-receipts'
import { CadClientProvider } from '@/features/cad'
import { HtmlViewAskProvider } from '@/features/html-views/view-host'
import {
  change,
  CONFLICTS,
  drawn,
  fakeCadClient,
  GONE_ROWS,
  MIXED_ROWS,
  PLAN_ROWS,
  PLAN_STEPS,
  PROJECT_ID,
  REACHING_ROWS,
  REACHING_STEPS,
  SCENES,
  SETTING_ROWS,
  SETTING_STEPS,
  STAIR_ROWS,
  UNREHEARSED_ROWS,
  UNREHEARSED_STEPS,
} from '../_fixtures/cad'
import {
  DOOR_SCENE,
  LEFT_ZONES,
  LOWER_WALL_SCENE,
  MOVED_SCENE,
  NARROWER,
  ROOM_SCENE,
  SILL_SCENE,
  SURFACE_SCENE,
  STORIES_SCENE,
  WALL_SCENE,
  WORDED_SCENE,
} from '../_fixtures/cad-plan'
import { FILINGS, proposalIdOf, transportFor, type DecidedChange } from '../_fixtures/cad-proposals'
import { CadFrame } from '../_fixtures/cad-frame'

const SHOWN: (DecidedChange & { name: string })[] = [
  { name: 'walls', change: drawn(WALL_SCENE, 'previewed', { id: 'walls' }), decided: 'proposed' },
  { name: 'stories', change: drawn(STORIES_SCENE, 'previewed', { id: 'stories' }), decided: 'proposed' },
  { name: 'stories-applied', change: drawn(STORIES_SCENE, 'applied', { id: 'stories-done' }), decided: 'applied' },
  { name: 'walls-caution', change: drawn(WALL_SCENE, 'previewed', { id: 'caution', cautions: [{ text: NARROWER, elements: [] }] }), decided: 'proposed' },
  {
    name: 'walls-caution-named',
    change: drawn(WALL_SCENE, 'previewed', {
      id: 'caution-named',
      cautions: [{ text: 'Zwei der Wände stehen an der Grenze zum Nachbarhaus.', elements: WALL_SCENE.changes.slice(0, 2).flatMap(({ guid }) => (guid ? [guid] : [])) }],
      outdatedZones: LEFT_ZONES.map((zone, at) => ({ ...zone, area: { before: 18.4 + at, after: 17.9 + at } })),
    }),
    decided: 'proposed',
  },
  { name: 'doors', change: drawn(DOOR_SCENE, 'previewed', { id: 'doors' }), decided: 'proposed' },
  { name: 'moved', change: drawn(MOVED_SCENE, 'previewed', { id: 'moved' }), decided: 'proposed' },
  { name: 'sills', change: drawn(SILL_SCENE, 'previewed', { id: 'sills' }), decided: 'proposed' },
  { name: 'lower-walls', change: drawn(LOWER_WALL_SCENE, 'previewed', { id: 'lower-walls' }), decided: 'proposed' },
  { name: 'surfaces', change: drawn(SURFACE_SCENE, 'previewed', { id: 'surfaces' }), decided: 'proposed' },
  {
    name: 'unrehearsed',
    change: change('previewed', {
      id: 'unrehearsed',
      title: 'Die Wohnungstüren werden breiter, die Einreichung bekommt einen Ordner',
      changes: UNREHEARSED_ROWS,
      rehearsed: false,
      unrehearsed: UNREHEARSED_STEPS,
      takeBack: 'partly',
      stays: UNREHEARSED_STEPS.slice(1).map(({ note }) => note),
    }),
    decided: 'proposed',
  },
  {
    name: 'reaching',
    change: change('previewed', {
      id: 'reaching',
      title: 'Geländer anpassen, Türfavoriten laden und die Einreichung ausgeben',
      changes: REACHING_ROWS,
      rehearsed: false,
      unrehearsed: REACHING_STEPS,
      takeBack: 'not',
      stays: ['Geländer anpassen'],
    }),
    decided: 'proposed',
  },
  {
    name: 'exported',
    change: change('applied', {
      id: 'exported',
      title: 'Den neuen Stand als IFC für die Statik ablegen',
      changes: REACHING_ROWS.slice(-1),
      rehearsed: false,
      unrehearsed: REACHING_STEPS.slice(-1),
      takeBack: 'not',
      outcome: { verified: 0, unverified: 0, undoName: '', answered: 1 },
    }),
    decided: 'applied',
  },
  {
    name: 'unrehearsed-applied',
    change: change('applied', {
      id: 'unrehearsed-done',
      title: 'Die Einreichung bekommt einen Ordner',
      changes: UNREHEARSED_ROWS.slice(-1),
      rehearsed: false,
      unrehearsed: UNREHEARSED_STEPS.slice(-1),
      takeBack: 'not',
      stays: UNREHEARSED_STEPS.slice(-1).map(({ note }) => note),
      outcome: { verified: 0, unverified: 0, undoName: '', answered: 1 },
    }),
    decided: 'applied',
  },
  {
    name: 'unrehearsed-partly',
    change: change('applied', {
      id: 'unrehearsed-partly',
      title: 'Die Wohnungstüren werden breiter, die Einreichung bekommt einen Ordner',
      changes: UNREHEARSED_ROWS,
      rehearsed: false,
      unrehearsed: UNREHEARSED_STEPS,
      takeBack: 'partly',
      outcome: { verified: 4, unverified: 1, undoName: '', missed: [{ guid: null, field: null, message: '', note: UNREHEARSED_STEPS[1].note }] },
    }),
    decided: 'applied',
  },
  { name: 'story-gone', change: change('previewed', { id: 'story-gone', title: 'Das leere Dachgeschoss und die alte Klassifizierung löschen', changes: GONE_ROWS, takeBack: 'not', stays: ['Löschen'] }), decided: 'proposed' },
  {
    name: 'plans-made',
    change: change('previewed', { id: 'plans-made', title: 'Schnitt C-C anlegen und auf ein neues Layout setzen', changes: PLAN_ROWS, rehearsed: false, unrehearsed: PLAN_STEPS, takeBack: 'not', stays: PLAN_STEPS.map(({ note }) => note) }),
    decided: 'proposed',
  },
  {
    name: 'settings',
    change: change('previewed', { id: 'settings', title: 'Geschoss, Layout und Ausschnitt für die Einreichung einstellen', changes: SETTING_ROWS, rehearsed: false, unrehearsed: SETTING_STEPS, takeBack: 'not', stays: SETTING_STEPS.map(({ note }) => note) }),
    decided: 'proposed',
  },
  {
    name: 'one-setting',
    change: change('previewed', { id: 'one-setting', title: 'Das 1. Obergeschoss auf 2,80 m Höhe setzen', changes: SETTING_ROWS.slice(1, 2), rehearsed: false, unrehearsed: SETTING_STEPS.slice(0, 1), takeBack: 'not' }),
    decided: 'proposed',
  },
  { name: 'stair', change: change('previewed', { id: 'stair', title: 'Die Treppe im Erdgeschoss breiter und flacher machen', changes: STAIR_ROWS }), decided: 'proposed' },
  { name: 'doors-applied', change: drawn(DOOR_SCENE, 'applied', { id: 'numbered' }), decided: 'applied' },
  { name: 'rooms', change: drawn(ROOM_SCENE, 'previewed', { id: 'rooms' }), decided: 'proposed' },
  { name: 'walls-applied', change: drawn(WALL_SCENE, 'applied', { id: 'done' }), decided: 'applied' },
  {
    name: 'doors-one-missing',
    change: drawn(DOOR_SCENE, 'applied', {
      id: 'missing',
      outcome: {
        verified: DOOR_SCENE.changes.length - 1,
        unverified: 1,
        undoName: 'Türen',
        notConfirmed: [{ ...DOOR_SCENE.changes[2], found: null }],
      },
    }),
    decided: 'applied',
  },
  {
    name: 'doors-deviating',
    change: drawn(DOOR_SCENE, 'applied', {
      id: 'deviating',
      outcome: {
        verified: DOOR_SCENE.changes.length - 6,
        unverified: 6,
        undoName: 'Türen',
        missed: [{ guid: null, field: null, message: '', note: 'Die Türliste auf Plan 204 wird neu gesetzt.' }],
        notConfirmed: [
          ...DOOR_SCENE.changes.slice(0, 4).map((row) => ({ ...row, field: 'Brandschutz/Feuerwiderstand', before: 'EI2 30-C', after: 'EI 90', found: 'EI2 30-C' })),
          { ...DOOR_SCENE.changes[5], found: null },
        ],
        alsoChanged: [
          { guid: 'new-wall', type: 'Wall', elementId: 'IW-31', story: 2, action: 'create', field: null, before: null, after: null },
          { guid: DOOR_SCENE.picture?.plan?.shapes.find(({ type, role }) => type === 'Wall' && role === 'context')?.guid ?? null, type: 'Wall', elementId: 'IW-04', story: 2, action: 'modify', field: 'offset', before: 0, after: 0.1 },
          { guid: 'gone-room', type: 'Zone', elementId: '2.06', story: 2, action: 'delete', field: null, before: null, after: null },
        ],
      },
    }),
    decided: 'applied',
  },
  {
    name: 'walls-also-changed',
    change: drawn(WALL_SCENE, 'applied', {
      id: 'also',
      revertible: false,
      outcome: {
        verified: 10,
        unverified: 0,
        undoName: 'Außenwände',
        alsoChanged: WALL_SCENE.changes.slice(0, 16).map((row, index) => ({
          ...row,
          guid: `also-${index}`,
          type: index < 13 ? 'Window' : 'Door',
          action: 'modify' as const,
          elementId: `F-0${index + 1}`,
          field: 'revealDepthFromSide',
          before: 0.185,
          after: 0.14,
        })),
      },
    }),
    decided: 'applied',
  },
  {
    name: 'walls-rooms-left',
    change: drawn(WALL_SCENE, 'applied', {
      id: 'rooms-left',
      outcome: { verified: 15, unverified: 0, undoName: 'Außenwände', updatedZones: [], outdatedZones: LEFT_ZONES },
    }),
    decided: 'applied',
  },
  {
    name: 'walls-unexpected',
    change: drawn(WALL_SCENE, 'applied', {
      id: 'unexpected',
      outcome: {
        verified: 15,
        unverified: 0,
        undoName: 'Außenwände',
        alsoChanged: DOOR_SCENE.changes.slice(0, 2).map((row) => ({ ...row, type: 'Slab' })),
      },
    }),
    decided: 'applied',
  },
  {
    name: 'walls-edited-since',
    change: drawn(WALL_SCENE, 'applied', { id: 'edited-since' }),
    decided: 'applied',
  },
  {
    name: 'walls-taken-back',
    change: drawn(WALL_SCENE, 'applied', { id: 'back', revertible: false, revertedBy: 'later' }),
    decided: 'applied',
  },
  {
    name: 'walls-conflict',
    change: drawn(WALL_SCENE, 'refused', {
      id: 'conflict',
      outcome: { error: { code: 'drift', message: 'x', changed: 'none' }, conflicts: CONFLICTS },
    }),
    decided: 'applied',
  },
  {
    name: 'walls-replaced',
    change: { ...drawn(WALL_SCENE, 'previewed', { id: 'replaced' }), status: 'superseded' },
    decided: 'proposed',
  },
  {
    name: 'walls-together',
    change: drawn(WALL_SCENE, 'previewed', { id: 'together' }),
    decided: 'proposed',
  },
  {
    name: 'walls-worded',
    change: change('previewed', { id: 'worded', ...WORDED_SCENE }),
    decided: 'proposed',
  },
  { name: 'proposed', change: change('previewed'), decided: 'proposed' },
  {
    name: 'proposed-large',
    change: change('previewed', {
      id: 'large',
      changes: MIXED_ROWS,
      title: 'Brand- und Schallschutz der Innenbauteile ergänzen',
    }),
    decided: 'proposed',
  },
  {
    name: 'proposed-empty',
    change: change('previewed', { id: 'empty', changes: [] }),
    decided: 'proposed',
  },
  { name: 'applying', change: change('applying'), decided: 'applied' },
  { name: 'applied', change: change('applied'), decided: 'applied' },
  {
    name: 'applied-partly-confirmed',
    change: change('applied', {
      id: 'partly',
      outcome: {
        verified: 3,
        unverified: 2,
        undoName: 'Feuerwiderstand der Trennwände auf EI 90 setzen',
      },
    }),
    decided: 'applied',
  },
  { name: 'refused-drift', change: change('refused'), decided: 'applied' },
  {
    name: 'refused-other',
    change: change('refused', {
      id: 'reserved',
      outcome: { error: { code: 'refused', message: 'x', changed: 'none' } },
    }),
    decided: 'applied',
  },
  { name: 'unknown', change: change('unknown'), decided: 'applied' },
  { name: 'never-reached', change: change('previewed', { id: 'never' }), decided: 'failed' },
  { name: 'dismissed', change: change('previewed', { id: 'dismissed' }), decided: 'dismissed' },
]

export function CadChangePreview(): JSX.Element {
  const { client, transport } = useMemo(() => {
    const changes = SHOWN.map((entry) => entry.change)
    return { client: fakeCadClient(SCENES.linked, changes), transport: transportFor(SHOWN, changes) }
  }, [])
  return (
    <CadFrame>
      <CadClientProvider value={client}>
        <HtmlViewAskProvider value={() => true}>
        <ProposalTransportProvider value={transport}>
          <main className="bg-background flex min-h-dvh flex-col gap-8 px-4 py-6">
            {SHOWN.map((entry) => (
              <State key={entry.name} name={entry.name}>
                <OperationProposalReceipt
                  proposalId={proposalIdOf(entry.change)}
                  title={entry.change.title}
                  operation="cad-change-apply"
                  input={{ params: { id: PROJECT_ID, changeId: entry.change.id } }}
                />
              </State>
            ))}
            {Object.keys(FILINGS).map((id) => (
              <State key={id} name={id}>
                <OperationProposalReceipt
                  proposalId={id}
                  title="IFC"
                  operation="cad-publish"
                  input={{ params: { id: PROJECT_ID } }}
                />
              </State>
            ))}
          </main>
        </ProposalTransportProvider>
        </HtmlViewAskProvider>
      </CadClientProvider>
    </CadFrame>
  )
}

const State = ({ name, children }: { name: string; children: ReactNode }): JSX.Element => (
  <section className="flex max-w-xl flex-col gap-2" data-testid={`state-${name}`}>
    <h2 className="text-muted-foreground text-xs">{name}</h2>
    {children}
  </section>
)
