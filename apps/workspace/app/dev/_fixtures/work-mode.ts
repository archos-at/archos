import type { ProposalTransport } from '@/features/cards/hooks/proposal-transport'
import type { ChangeOnCard } from '@/features/cad'
import type { ProposalDecision } from '@/lib/autonomy/wire'
import { ProposalRequestError } from '@/lib/proposals/client'
import type { OperationTargetView, ProposedChangeStatus, ProposedChangeView } from '@/lib/proposals/types'
import { change, drawn, PROJECT_ID } from './cad'
import { DOOR_SCENE, LEFT_ZONES, WALL_SCENE } from './cad-plan'

export interface ModeScene {
  name: string
  status: ProposedChangeStatus
  operation: string
  title: string
  input: Record<string, unknown>
  decision: ProposalDecision
  change?: ChangeOnCard
  targets?: readonly OperationTargetView[]
}

const said = (over: Partial<ProposalDecision> = {}): ProposalDecision => ({
  through: null,
  running: false,
  asks: [],
  measured: null,
  differs: [],
  takenBack: null,
  canTakeBack: false,
  ...over,
})
const DONE = said({ through: 'mode', measured: 'as_announced' })

const model = (
  name: string,
  status: ProposedChangeStatus,
  shown: ChangeOnCard,
  decision: ProposalDecision
): ModeScene => ({
  name,
  status,
  operation: 'cad-change-apply',
  title: shown.title,
  input: { params: { id: PROJECT_ID, changeId: shown.id } },
  decision,
  change: shown,
})

const plain = (
  name: string,
  status: ProposedChangeStatus,
  decision: ProposalDecision,
  over: Partial<ModeScene> = {}
): ModeScene => ({
  name,
  status,
  operation: 'project-folder-create',
  title: 'Ordner anlegen',
  input: { params: { id: PROJECT_ID }, body: { name: 'Behörde' } },
  decision,
  targets: [{ type: 'project', id: PROJECT_ID, name: 'Lindengasse 12' }],
  ...over,
})

const MOVED: Partial<ModeScene> = {
  operation: 'document-move',
  input: { params: { id: 'doc-1' }, body: { folderId: 'folder-1' } },
  targets: [
    { type: 'document', id: 'doc-1', name: 'Lageplan 1:500.pdf' },
    { type: 'folder', id: 'folder-1', name: 'Einreichung' },
  ],
}

const DELETED: ChangeOnCard['changes'] = WALL_SCENE.changes
  .slice(0, 3)
  .map((row) => ({ ...row, action: 'delete', field: null, before: null, after: null, section: undefined }))

const ADJUSTED: ChangeOnCard['changes'] = ['referenceLineLocation', 'offset'].flatMap((field) =>
  WALL_SCENE.changes.slice(0, 14).map((row) => ({ ...row, field, before: null, after: null, section: undefined }))
)

export const MODE_SCENES: readonly ModeScene[] = [
  model('model-running', 'proposed', drawn(WALL_SCENE, 'applying', { id: 'running' }), said({ through: 'mode', running: true })),
  model(
    'model-rooms-follow',
    'proposed',
    drawn(WALL_SCENE, 'applied', { id: 'rooms', outcome: { verified: 15, unverified: 0, undoName: 'Außenwände', outdatedZones: LEFT_ZONES, zonesFollow: true } }),
    said({ through: 'mode', running: true })
  ),
  model(
    'model-running-question',
    'proposed',
    drawn(WALL_SCENE, 'applying', { id: 'question', waiting: 'question' }),
    said({ through: 'mode', running: true })
  ),
  model('model-done', 'applied', drawn(WALL_SCENE, 'applied', { id: 'done' }), DONE),
  model(
    'model-not-whole',
    'applied',
    drawn(WALL_SCENE, 'applied', {
      id: 'not-whole',
      takeBack: 'not',
    }),
    said({ through: 'mode', measured: 'otherwise', differs: [{ code: 'no_way_back' }] })
  ),
  model(
    'model-taken-back-by-itself',
    'failed',
    drawn(DOOR_SCENE, 'applied', { id: 'itself', revertible: false, revertedBy: 'later' }),
    said({ through: 'mode', measured: 'otherwise', differs: [{ code: 'not_confirmed', count: 2 }], takenBack: 'by_mode' })
  ),
  model(
    'model-adjusted-along',
    'applied',
    drawn(WALL_SCENE, 'applied', { id: 'along', outcome: { verified: 15, unverified: 0, undoName: 'Außenwände', alsoChanged: ADJUSTED } }),
    DONE
  ),
  model(
    'model-rooms-old',
    'applied',
    drawn(WALL_SCENE, 'applied', { id: 'old', outcome: { verified: 15, unverified: 0, undoName: 'Außenwände', outdatedZones: LEFT_ZONES, zonesFollow: false } }),
    DONE
  ),
  model(
    'model-taken-back-by-person',
    'applied',
    drawn(WALL_SCENE, 'applied', { id: 'person', revertible: false, revertedBy: 'later', stays: ['referenceLineLocation'] }),
    DONE
  ),
  model(
    'model-otherwise',
    'applied',
    drawn(DOOR_SCENE, 'applied', { id: 'otherwise' }),
    said({ through: 'mode', measured: 'otherwise', differs: [{ code: 'touched_more', count: 3, type: 'Window' }] })
  ),
  model('model-unclear', 'failed', change('unknown', { id: 'unclear' }), said({ through: 'mode', measured: 'unknown' })),
  model(
    'model-asked-deletes',
    'proposed',
    change('previewed', { id: 'deletes', title: '3 Innenwände im 2. OG löschen', changes: DELETED }),
    said({ asks: [{ code: 'deletes_elements', count: 3, type: 'Wall' }] })
  ),
  model(
    'model-asked-twice',
    'proposed',
    drawn(WALL_SCENE, 'previewed', { id: 'twice', takeBack: 'partly', stays: ['Mehrschichtaufbau „AW 38 HLZ + 14 WDVS“'] }),
    said({ asks: [{ code: 'overwrites_formulas', count: 2 }, { code: 'no_way_back' }] })
  ),
  plain('plain-running', 'proposed', said({ through: 'mode', running: true })),
  plain('plain-done', 'applied', said({ ...DONE, canTakeBack: true })),
  plain('plain-moved', 'applied', said({ ...DONE, canTakeBack: true }), MOVED),
  plain('plain-worked-on-since', 'applied', said({ ...DONE, canTakeBack: true }), MOVED),
  plain('plain-taken-back', 'applied', said({ ...DONE, takenBack: 'by_person' })),
  plain(
    'plain-taken-back-by-itself',
    'failed',
    said({ through: 'mode', measured: 'otherwise', differs: [{ code: 'not_as_asked' }], takenBack: 'by_mode' })
  ),
  plain('plain-failed', 'failed', said({ through: 'mode', measured: 'nothing_changed' })),
  plain('plain-asked', 'proposed', said({ asks: [{ code: 'changes_readers' }, { code: 'renames_on_clash' }] }), MOVED),
  plain('plain-asked-always', 'proposed', said({ asks: [{ code: 'always_asks' }] }), {
    ...MOVED,
    operation: 'document-delete',
    title: 'Dokument endgültig löschen',
    input: { params: { id: 'doc-1' } },
    targets: MOVED.targets?.slice(0, 1),
  }),
]

export const modeProposalId = (name: string): string => `mode-${name}`

const proposalOf = (scene: ModeScene): ProposedChangeView =>
  ({
    id: modeProposalId(scene.name),
    kind: 'operation',
    projectId: PROJECT_ID,
    status: scene.status,
    canDecide: scene.status === 'proposed',
    payload: { operation: scene.operation, input: scene.input, summary: scene.title },
    results: null,
    decidedAt: null,
    decidedByName: null,
    targets: scene.targets,
    decision: scene.decision,
  }) as unknown as ProposedChangeView

export function modeTransport(scenes: readonly ModeScene[] = MODE_SCENES): ProposalTransport {
  const held = new Map(scenes.map((scene) => [modeProposalId(scene.name), proposalOf(scene)]))
  const answer = async (id: string, over: Partial<ProposedChangeView> = {}) => {
    const proposal = held.get(id)
    if (!proposal) throw new ProposalRequestError(404, 'NOT_FOUND', 'dev')
    const next = { ...proposal, ...over } as ProposedChangeView
    held.set(id, next)
    return { proposal: next }
  }
  return {
    live: false,
    get: (id) => answer(id),
    apply: (id) => answer(id, { status: 'applied', canDecide: false }),
    dismiss: (id) => answer(id, { status: 'dismissed', canDecide: false }),
    takeBack: async (id) => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      if (id === modeProposalId('plain-worked-on-since'))
        throw new ProposalRequestError(409, 'CONFLICT', 'dev', { reason: 'proposal-changed-since' })
      const { proposal } = await answer(id)
      return answer(id, { decision: proposal.decision && { ...proposal.decision, takenBack: 'by_person', canTakeBack: false } })
    },
  }
}
