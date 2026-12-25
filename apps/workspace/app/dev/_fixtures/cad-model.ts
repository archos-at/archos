import type { CadSharedModelView, ModelCopyStanding } from '@/lib/cad/states/state-wire'
import type { CadDeviceView, CadModelView } from '@/lib/cad/wire'

export const PROJECT_ID = '3f6b1c1e-5a0e-4a44-9a51-0d6f2f1f7a01'
const NOW = Date.now()
export const ago = (minutes: number): string => new Date(NOW - minutes * 60_000).toISOString()
export const guid = (index: number): string =>
  `${index.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`
export const MODEL_ID = guid(950)
export const ifcId = (index: number): string => `2O2Fr$t4X7Zf8NOew3${index.toString().padStart(4, '0')}`

export const device = (over: Partial<CadDeviceView> = {}): CadDeviceView => ({
  id: 'device-1',
  name: 'Studio-PC 04',
  model: 'Dell Precision 3660',
  platform: 'windows',
  connectorVersion: '1.0.0',
  version: '1.0.0',
  connectedAt: ago(60 * 24 * 12),
  lastSeenAt: ago(0),
  live: true,
  problems: [],
  ...over,
})

const guids = (count: number): string[] =>
  Array.from({ length: Math.min(count, 50) }, (_, index) => guid(index + 1))

export const standing = (over: Partial<ModelCopyStanding> = {}): ModelCopyStanding => ({
  newest: { at: ago(4), by: 'Anna Berger' },
  copying: { kind: 'on', since: ago(60 * 24 * 26) },
  answers: { kind: 'newest' },
  ...over,
})

export const pausedBy = (name: string | null, minutes = 0): ModelCopyStanding['copying'] => ({ kind: 'paused', since: ago(minutes), by: name })

export const sharedModel = (over: Partial<CadSharedModelView> = {}): CadSharedModelView => ({
  id: MODEL_ID,
  name: 'Lindengasse 12, Einreichung',
  documentId: guid(951),
  standing: standing(),
  current: true,
  ...over,
})

export const model = (over: Partial<CadModelView> = {}): CadModelView => ({
  deviceId: 'device-1',
  instanceId: guid(900),
  deviceName: 'Studio-PC 04',
  projectKey: 'a'.repeat(64),
  projectName: 'Lindengasse 12, Einreichung',
  projectKind: 'teamwork',
  cadVersion: '28',
  warning: null,
  selection: { count: 17, guids: guids(17) },
  highlighted: false,
  linkedProjectId: PROJECT_ID,
  linkedProjectName: 'Wohnbau Lindengasse',
  linkedModelId: MODEL_ID,
  shares: true,
  ...over,
})
