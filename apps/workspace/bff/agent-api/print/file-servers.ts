import { at, byteSize, column, counted, dayColumn, factLine, list, namesOf, titled, type Chosen } from './layout'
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

const SILENT = { away: 'the server cannot be reached', late: 'no answer in time' } as const

export const onOfficeServer = list(
  'hits',
  'files on the office’s server',
  [column('path'), column('project', 'projectName'), column('projectId'), column('size', 'size', ({ size }) => (typeof size === 'number' ? byteSize(size) : null)), dayColumn('changed', 'modified'), column('copy in the project', 'in_project', ({ in_project }) => at(in_project, 'document_id'))],
  ({ unsearched, projects }) => ({
    notes: [
      ...(projects === 0 ? ['None of these projects has a folder on the office’s server.'] : []),
      ...recordsIn(unsearched).map(({ projectName, because }) => `Not searched: ${String(projectName)}, ${because === 'away' ? SILENT.away : SILENT.late}. Say so.`),
    ],
  }),
)

export const serverFolderChoices = list(
  'folders',
  'folders',
  [column('folder'), column('files'), column('folders of several projects in it', 'holds'), dayColumn('changed', 'modified'), column('linked to', 'linkedTo', ({ linkedTo }) => projectsOf(linkedTo)), column('probably of', 'likely', likely)],
  (body) => ({ notes: [...(body.complete === false ? ['Not every folder is listed.'] : []), ...(Array.isArray(body.files) && body.files.length > 0 ? [`Files directly in it: ${body.files.join(', ')}`] : [])], aside: ['name', 'path'] }),
)

export const serverCopiesInProjects = list(
  'copies',
  'documents copied from the server',
  [column('name'), column('documentId'), column('project', 'projectName'), column('projectId'), column('path'), column('copied by', 'copiedBy'), dayColumn('copied', 'copiedAt'), column('stays', 'stays')],
  ({ complete, toDelete }) => ({
    notes: [
      ...(complete === false ? ['There are more, only the newest are listed.'] : []),
      ...recordsIn(at(toDelete, 'projects')).map(({ projectName, documentIds }) => `Nobody worked on ${Array.isArray(documentIds) ? documentIds.length : 0} copies in ${String(projectName)} since: they can go to the bin.`),
    ],
    aside: ['toDelete'],
  }),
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
    column('connected by', 'connectedBy'),
  ],
  ({ invitations }) => ({
    aside: ['installers'],
    ...(recordsIn(invitations).length > 0 ? { sections: [titled(recordsIn(invitations), INVITATION, 'open links to connect a server')] } : {}),
  }),
)

const COPY_FACTS = [column('status'), column('of folder', 'folder'), column('done'), column('of', 'total'), column('left to try', 'left'), column('problem')]
const COPIED_FILE = [column('path'), column('outcome', 'status'), column('documentId'), column('problem'), column('filed in', 'filedIn', ({ filedIn }) => at(filedIn, 'path'))]

export const serverCopies = list('runs', 'copies from the server', [column('id'), ...COPY_FACTS, dayColumn('started', 'startedAt')])

export const serverCopy: Chosen = (body) =>
  Array.isArray(body.files)
    ? {
        noun: 'files',
        rows: recordsIn(body.files),
        columns: COPIED_FILE,
        facts: [`Copy ${String(body.id)} is ${String(body.status)}: ${String(body.done)} of ${String(body.total)} files done, ${String(body.left)} left to try${body.problem ? `, ${String(body.problem)}` : ''}.`, ...(factLine('Outcomes', counted(body.counts)).facts ?? [])],
        aside: ['id', 'status', 'folder', 'folderId', 'done', 'total', 'left', 'problem', 'startedAt', 'counts'],
      }
    : null

export const serverCopyPlan: Chosen = (body) =>
  typeof body.files === 'number'
    ? {
        noun: 'files',
        rows: [],
        columns: [],
        facts: [`${body.files} files to copy, ${byteSize(Number(body.bytes))}; ${String(body.alreadyThere)} are in the project already.${Number(body.notTaken) > 0 ? ` ${String(body.notTaken)} more are of a kind no project takes and stay on the server.` : ''}${body.complete === false ? ' There are more than were counted.' : ''} One copy takes at most ${String(body.most)}.`],
        aside: ['files', 'bytes', 'alreadyThere', 'notTaken', 'unopened', 'complete', 'most'],
      }
    : null
