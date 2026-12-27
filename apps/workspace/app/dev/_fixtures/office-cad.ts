import type { OfficeCadClient } from '@/adapters/api/office-cad-client'
import type { OfficeComputerView, OfficeModelView, OfficePerson } from '@/lib/cad/office-wire'
import { ago, guid, pausedBy, PROJECT_ID, standing } from './cad-model'

const DAY = 24 * 60

export const officeComputers: OfficeComputerView[] = [
  {
    id: 'computer-1',
    person: { id: 'user-1', name: 'Anna Berger' },
    mine: true,
    model: 'Apple MacBook Pro',
    platform: 'macos',
    name: 'MacBook Anna',
    connectedAt: ago(40 * DAY),
    lastSeenAt: ago(0),
    live: true,
    version: '1.0.0',
    newerVersion: null,
    newerArrives: null,
    triesFirst: false,
    knownNewest: true,
    previewAfter: null,
    cadVersions: ['30'],
    projects: [{ id: PROJECT_ID, name: 'Wohnbau Lindengasse' }],
    hiddenProjects: 0,
    updatesBy: 'automatic',
    updatesItself: true,
    update: { version: '1.0.0', part: 'connector', outcome: 'started', reason: null, at: ago(2 * DAY) },
  },
  {
    id: 'computer-2',
    person: { id: 'user-2', name: 'Jonas Weiß' },
    mine: false,
    model: 'Lenovo ThinkPad X1 Carbon',
    platform: 'windows',
    name: 'NB-0417',
    connectedAt: ago(90 * DAY),
    lastSeenAt: ago(190),
    live: false,
    version: '0.9.2',
    newerVersion: '1.0.0',
    newerArrives: { by: 'installer' },
    triesFirst: false,
    knownNewest: false,
    previewAfter: null,
    cadVersions: ['27', '28'],
    projects: [{ id: PROJECT_ID, name: 'Wohnbau Lindengasse' }],
    hiddenProjects: 1,
    updatesBy: 'notify',
    updatesItself: false,
    update: null,
  },
  {
    id: 'computer-3',
    person: { id: 'user-3', name: 'Mira Kovač' },
    mine: false,
    model: null,
    platform: 'windows',
    name: 'Studio-PC 04',
    connectedAt: ago(12 * DAY),
    lastSeenAt: ago(0),
    live: true,
    version: '1.0.0',
    newerVersion: null,
    newerArrives: null,
    triesFirst: false,
    knownNewest: true,
    previewAfter: null,
    cadVersions: [],
    projects: [{ id: guid(960), name: 'Schule Aspern, Zubau' }],
    hiddenProjects: 0,
    updatesBy: 'automatic',
    updatesItself: true,
    update: { version: '1.0.1', part: 'connector', outcome: 'rolled_back', reason: 'no_status', at: ago(90) },
  },
]

export const officeNotConnected: OfficePerson[] = ['Clara Huber', 'David Novak', 'Eva Steiner'].map((name, at) => ({ id: `user-${at + 10}`, name }))

export const officeModels: OfficeModelView[] = [
  {
    id: guid(950),
    name: 'Lindengasse 12, Einreichung',
    project: { id: PROJECT_ID, name: 'Wohnbau Lindengasse' },
    firstCopyAt: ago(26 * DAY),
    document: { id: guid(951), name: 'Lindengasse 12, Einreichung.ifc' },
    standing: standing({ newest: { at: ago(4), by: 'Jonas Weiß' } }),
    copies: 14,
    mayDelete: true,
  },
  {
    id: guid(952),
    name: 'Schule Aspern Zubau',
    project: { id: guid(960), name: 'Schule Aspern, Zubau' },
    firstCopyAt: null,
    document: null,
    standing: standing({ newest: null, copying: pausedBy('Jonas Weiß', 3 * DAY), answers: { kind: 'not-read' } }),
    copies: 0,
    mayDelete: true,
  },
]

export function fakeOfficeCadClient(empty = false): OfficeCadClient {
  let computers = empty ? [] : officeComputers
  let models = empty ? [] : officeModels
  return {
    computers: () => Promise.resolve({ computers, notConnected: officeNotConnected }),
    endComputer: async (id) => void (computers = computers.filter((one) => one.id !== id)),
    models: () => Promise.resolve({ models, hidden: empty ? 0 : 2 }),
    pause: async (_project, id, paused) =>
      void (models = models.map((one) =>
        one.id === id ? { ...one, standing: { ...one.standing, copying: paused ? pausedBy(null) : { kind: 'on', since: ago(0) } } } : one
      )),
    deleteCopies: async (_project, id) =>
      void (models = models.map((one) =>
        one.id === id
          ? { ...one, standing: standing({ newest: null, copying: pausedBy(null), answers: { kind: 'not-read' } }), document: null, firstCopyAt: null, copies: 0 }
          : one
      )),
  }
}
