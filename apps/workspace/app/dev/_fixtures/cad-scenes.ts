import type { CadOffice } from '@/features/cad'
import type { CadSharedModelView } from '@/lib/cad/states/state-wire'
import type { CadConnectionView, CadModelView } from '@/lib/cad/wire'
import type { CadInstaller } from '@/lib/cad/setup-wire'
import { device, model } from './cad-model'

const ago = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString()

export interface CadScene {
  connection: CadConnectionView | 'loading' | 'failed'
  projects?: string[]
  shared?: CadSharedModelView[]
  /** What the add-on's bridge answers; without it the page is in a browser. */
  host?: { state: string; organizationName?: string; openProject?: string; reason?: string }
  office?: CadOffice
  offline?: boolean
  signedOut?: boolean
  switchedOff?: boolean
  relink?: boolean
  install?: boolean
  show?: 'missing' | 'failed'
  /** How many annotations colleagues left open on the model. */
  marks?: number
}

const OFFICE: CadOffice = {
  name: 'Berger Architekten',
  canCreateProjects: true,
  managesOffice: false,
  organizations: [
    { id: 'org-1', name: 'Berger Architekten', current: true },
    { id: 'org-2', name: 'Atelier Nord', current: false },
  ],
}
const NAME = 'Lindengasse 12, Einreichung'
const SECOND = '22222222-1111-4111-8111-111111111111'

export const INSTALLERS: CadInstaller[] = [
  { system: 'windows', signed: false, fileName: 'workspace-panel-setup-1.0.0.exe', address: 'https://files.example.test/unsigned/workspace-panel-setup-1.0.0.exe', version: '1.0.0', sha256: '5d3a'.repeat(16) },
  { system: 'macos', signed: false, fileName: 'workspace-panel-setup-1.0.0.pkg', address: 'https://files.example.test/unsigned/workspace-panel-setup-1.0.0.pkg', version: '1.0.0', sha256: null },
]

export const connection = (over: Partial<CadConnectionView> = {}): CadConnectionView => ({
  sharesModels: true,
  officeReports: 'on',
  installers: INSTALLERS,
  devices: [device()],
  models: [model()],
  ...over,
})
const nothing: CadConnectionView = { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [], models: [] }

export const unlinked = model({
  linkedProjectId: null,
  linkedProjectName: null,
  projectName: 'Lindengasse_12_Wohnbau.pln',
})
const other = model({
  instanceId: SECOND,
  projectKey: 'b'.repeat(64),
  projectName: 'Volksschule Hietzing',
  linkedProjectId: 'project-1',
  linkedProjectName: 'Volksschule Hietzing',
  selection: null,
})

const inside = (over: Omit<CadScene, 'connection'> & Partial<Pick<CadScene, 'connection'>> = {}): CadScene => ({
  connection: connection(),
  office: OFFICE,
  ...over,
  host: { state: 'connected', organizationName: 'Berger Architekten', openProject: NAME, ...over.host },
})
const faulty = (reason: string, models: CadModelView[] = []): CadScene =>
  inside({
    connection: {
      sharesModels: true,
      officeReports: 'on',
      installers: INSTALLERS,
      devices: [device({ problems: [{ reason, message: 'x', instanceId: models[0]?.instanceId ?? null }] })],
      models,
    },
  })
const broken = (reason: string): CadScene => inside({ connection: nothing, host: { state: 'problem', reason } })
const selected = (count: number, types?: Record<string, number>): CadScene =>
  inside({ connection: connection({ models: [model({ selection: { count, guids: [], types } })] }) })

export const SCENES = {
  linked: inside(),
  marks: inside({ marks: 3 }),
  'sharing-asks': inside({ connection: connection({ models: [model({ linkedModelId: null, shares: null })] }) }),
  highlighted: inside({ connection: connection({ models: [model({ highlighted: true })] }) }),
  unlinked: inside({ connection: connection({ models: [unlinked] }), host: { state: 'connected', openProject: 'Lindengasse_12_Wohnbau' } }),
  'no-projects': inside({ connection: connection({ models: [unlinked] }), host: { state: 'connected', openProject: 'Lindengasse_12_Wohnbau' }, projects: [] }),
  relink: inside({ relink: true, connection: connection({ models: [model({ linkedProjectId: 'project-0' })] }) }),
  loading: inside({ connection: 'loading' }),
  connecting: inside({ connection: nothing, host: { state: 'connecting' } }),
  asking: inside({ connection: nothing, host: { state: 'asking' } }),
  slow: inside({ connection: nothing, host: { state: 'connecting' } }),
  'signed-out': inside({ connection: 'failed', signedOut: true }),
  offline: inside({ connection: 'failed', offline: true }),
  unreachable: inside({ connection: 'failed' }),
  'other-office': inside({ connection: nothing, host: { state: 'connected', organizationName: 'Atelier Nord' } }),
  'other-account': inside({ connection: nothing, host: { state: 'connected', organizationName: 'Studio Ost' } }),
  'not-connected': inside({ connection: nothing, host: { state: 'not-connected' } }),
  'sign-in-failed': inside({ connection: nothing, host: { state: 'not-connected', reason: 'sign_in_unreachable' } }),
  'browser-new': { connection: nothing, office: OFFICE },
  'browser-admin': { connection: nothing, office: { ...OFFICE, managesOffice: true } },
  'browser-no-file': { connection: { ...nothing, installers: [] }, office: OFFICE },
  'browser-windows-only': { connection: { ...nothing, installers: INSTALLERS.slice(0, 1) }, office: OFFICE },
  'browser-linked': { connection: connection(), office: OFFICE },
  'browser-install': { connection: connection(), office: OFFICE, install: true },
  'browser-unlinked': { connection: connection({ models: [unlinked] }), office: OFFICE },
  'browser-several': { connection: connection({ models: [unlinked, other] }), office: OFFICE },
  'browser-no-model': { connection: connection({ models: [] }), office: OFFICE },
  'browser-loading': { connection: 'loading', office: OFFICE },
  'browser-unreachable': { connection: 'failed', office: OFFICE },
  'browser-switched-off': { connection: nothing, switchedOff: true },
  'connector-missing': broken('connector_missing'),
  'connector-stopped': broken('connector_stopped'),
  'connector-outdated': broken('connector_outdated'),
  'no-key-store': broken('no_key_store'),
  'tapir-missing': faulty('missing_tapir'),
  'tapir-old': faulty('outdated_tapir'),
  unsupported: faulty('unsupported_version'),
  blocked: faulty('unresponsive'),
  frozen: faulty('not_answering', [model()]),
  trouble: broken('something_new'),
  several: inside({ connection: connection({ models: [unlinked, other] }), host: { state: 'connected', openProject: 'Umbau' } }),
  'no-model': inside({ connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device()], models: [] }, host: { state: 'connected', openProject: '' } }),
  elsewhere: inside({ connection: connection({ models: [other] }), host: { state: 'connected', openProject: 'Volksschule Hietzing' } }),
  away: { office: OFFICE, connection: { sharesModels: true, officeReports: 'on', installers: INSTALLERS, devices: [device({ live: false, lastSeenAt: ago(190) })], models: [] } },
  'switched-off': inside({ switchedOff: true }),
  'selected-none': inside({ connection: connection({ models: [model({ selection: { count: 0, guids: [], types: {} } })] }) }),
  'selected-walls': selected(17, { Wall: 17 }),
  'selected-many': selected(1240),
} satisfies Record<string, CadScene>

export type SceneName = keyof typeof SCENES
export const isSceneName = (value: string | null): value is SceneName =>
  value !== null && Object.hasOwn(SCENES, value)
export const sceneNamed = (name: SceneName): CadScene => SCENES[name]
