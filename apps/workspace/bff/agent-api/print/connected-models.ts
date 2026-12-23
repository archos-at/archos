import { isRecord } from '../json-record'
import { type Chosen, column, dayColumn, list, namesOf, within } from './layout'

export const modelSharing: Chosen = (body) =>
  typeof body.on === 'boolean' ? { noun: 'settings', rows: [body], columns: [column('open models share their state', 'on')] } : null

const COMPUTER_COLUMNS = [
  column('id'),
  within('person', 'person', 'name'),
  column('computer', 'model'),
  column('system', 'platform'),
  column('network name', 'name'),
  column('connected now', 'live'),
  column('last seen', 'lastSeenAt'),
  column('projects', 'projects', (row) => namesOf(row.projects)),
  column('projects you may not open', 'hiddenProjects'),
]

const MODEL_COPY_COLUMNS = [
  column('modelId', 'id'),
  column('model', 'name'),
  within('project', 'project', 'name'),
  within('projectId', 'project', 'id'),
  column('copying', 'sharing'),
  dayColumn('first copy', 'firstCopyAt'),
  column('newest copy', 'newest', ({ newest }) => (isRecord(newest) ? newest.at : undefined)),
  column('copies'),
  within('documentId', 'document', 'id'),
]

export const connectedComputers = list('computers', 'connected computers', COMPUTER_COLUMNS, ({ notConnected }) =>
  Array.isArray(notConnected) && notConnected.length > 0 ? { facts: [`People of the office without one: ${namesOf(notConnected)}.`] } : {}
)

export const modelCopies = list('models', 'models', MODEL_COPY_COLUMNS, ({ hidden }) =>
  typeof hidden === 'number' && hidden > 0 ? { facts: [`In projects you may not open: ${hidden} more.`] } : {}
)
