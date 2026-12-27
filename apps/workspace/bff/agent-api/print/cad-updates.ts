import { type Chosen, at, column, dayColumn, list, within } from './layout'

const OFFICE_UPDATE_COLUMNS = [
  within('computers take a new version', 'choice', 'mode'),
  within('days after it came out', 'choice', 'delayDays'),
  within('version the office approved', 'choice', 'approvedVersion'),
  within('computers that try it first', 'choice', 'first'),
  within('newest version', 'newest', 'version'),
  within('came out', 'newest', 'publishedAt'),
  within('taken back', 'newest', 'withdrawn'),
  within('chosen at', 'set', 'chosenAt'),
  within('chosen by', 'set', 'by'),
]

export const officeUpdates: Chosen = (body) =>
  typeof at(body.choice, 'mode') === 'string' ? { noun: 'settings', rows: [body], columns: OFFICE_UPDATE_COLUMNS } : null

const RELEASE_VERSION_COLUMNS = [
  column('version'),
  column('share of computers', 'share'),
  dayColumn('taken back', 'withdrawnAt'),
  column('why', 'withdrawnReason'),
  column('by', 'updatedByEmail'),
  dayColumn('changed', 'updatedAt'),
]

const releaseFacts = (release: unknown): string[] => {
  const version = at(release, 'version')
  return typeof version === 'string'
    ? [`On offer: ${version}, commit ${String(at(release, 'commit'))}, out since ${String(at(release, 'publishedAt'))}.`]
    : ['No signed release is on offer.']
}

export const cadReleases = list('versions', 'versions the platform set', RELEASE_VERSION_COLUMNS, ({ release }) => ({ facts: releaseFacts(release) }))
