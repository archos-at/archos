import { at, column, dayColumn, list, namesOf, titled } from './layout'
import { recordsIn } from './table'

const awaySince = (row: Readonly<Record<string, unknown>>) => (row.connected === true ? null : row.awaySince ?? row.lastSeenAt)

const likely = (row: Readonly<Record<string, unknown>>) =>
  recordsIn(row.likely).map(({ projectId, projectName, score }) => ({ projectId, project: projectName, ...(typeof score === 'number' ? { likely: `${Math.round(score * 100)} %` } : {}) }))

const projectsOf = (value: unknown) => recordsIn(value).map(({ projectName, folder }) => ({ project: projectName, ...(folder === undefined ? {} : { folder }) }))

export const linkedServerFolders = list('folders', 'linked folders', [
  column('path'),
  column('folder'),
  column('serverId'),
  column('server', 'serverName'),
  column('reachable now', 'connected'),
  column('away since', 'awaySince', awaySince),
  column('problem'),
  column('takes new files', 'saves'),
  dayColumn('linked', 'linkedAt'),
])

export const serverFolderChoices = list(
  'folders',
  'folders',
  [column('folder'), column('files'), dayColumn('changed', 'modified'), column('linked to', 'linkedTo', ({ linkedTo }) => projectsOf(linkedTo)), column('probably of', 'likely', likely)],
  (body) => ({ ...(body.complete === false ? { notes: ['Not every folder is listed.'] } : {}), aside: ['name', 'path'] }),
)

const READING = [['files', 'files'], ['read', 'read'], ['withoutText', 'without text'], ['waiting', 'waiting']] as const

const readingOf = (reading: unknown) => READING.flatMap(([key, words]) => (typeof at(reading, key) === 'number' ? [`${String(at(reading, key))} ${words}`] : [])).join(', ')

const updateOf = ({ update }: Readonly<Record<string, unknown>>) =>
  at(update, 'state') === undefined ? null : at(update, 'state') === 'current' ? 'up to date' : [at(update, 'version'), at(update, 'state'), at(update, 'problem')].filter(Boolean).join(' ')

const INVITATION = [column('invitationId', 'id'), column('made by', 'madeBy'), column('valid until', 'expiresAt')]

export const fileServers = list(
  'servers',
  'file servers',
  [
    column('id'),
    column('name'),
    column('system', 'platform'),
    column('version'),
    column('update', 'update', updateOf),
    column('reachable now', 'connected'),
    column('last seen', 'lastSeenAt'),
    column('shares', 'folders', ({ folders }) => namesOf(folders)),
    column('its files', 'reading', ({ reading }) => readingOf(reading)),
    column('linked', 'links', ({ links }) => projectsOf(links)),
    dayColumn('connected', 'connectedAt'),
  ],
  ({ invitations }) => ({
    aside: ['installers'],
    ...(recordsIn(invitations).length > 0 ? { sections: [titled(recordsIn(invitations), INVITATION, 'open links to connect a server')] } : {}),
  }),
)
