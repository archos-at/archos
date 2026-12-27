import {
  releaseNoteListQuerySchema,
  releaseNoticePreferenceBodySchema,
  releaseSummarySeenBodySchema,
} from '@/lib/release-notes/release-notes-wire'
import type { AgentOperation } from '../operation'

export const releaseNotesOperations = [
  {
    name: 'release-note-list',
    domain: 'organization',
    summary: 'List what changed in the product, week by week',
    description:
      'The release notes members read under What’s new, newest week first: each change with its section (features, ' +
      'improvements, fixes, deprecations, upgrade, other), product area and text in English and German, plus the ' +
      'week’s summary. Page with `limit` and `nextCursor`; narrow with `area`; `areas` counts changes per area. The' +
      ' same for every organization. Use it to say whether the product can do something now, or what changed since ' +
      'a date.',
    method: 'GET',
    path: '/api/release-notes',
    query: releaseNoteListQuerySchema,
    load: () => import('@/app/api/release-notes/route'),
  },
  {
    name: 'release-summary-unseen-get',
    domain: 'organization',
    summary: 'Read the newest weekly summary the person has not seen',
    description:
      'The newest week’s release-notes summary, in English and German, when the person has not seen it yet; ' +
      '`{ summary: null }` once they have, or when the newest week has no summary. What the app marks as new in the account menu. ' +
      'To read the summaries themselves, use preference-get `view: release-notes`.',
    method: 'GET',
    path: '/api/release-notes/unseen-summary',
    load: () => import('@/app/api/release-notes/unseen-summary/route'),
  },
  {
    name: 'release-summary-seen-mark',
    domain: 'organization',
    summary: 'Record that the person has seen a weekly summary',
    description:
      'Records `week` (from preference-get `view: release-unseen`) as seen, so the app no longer marks it as new on any ' +
      'device; `stop: true` also turns the mark off, as preference-change `act: release-notice` does. Never moves back to an ' +
      'older week; a week without a published summary is refused.',
    method: 'POST',
    path: '/api/release-notes/seen',
    body: releaseSummarySeenBodySchema,
    idempotent: true,
    load: () => import('@/app/api/release-notes/seen/route'),
  },
  {
    name: 'release-summary-notice-get',
    domain: 'organization',
    summary: 'Read whether the person wants new weeks marked in the account menu',
    description: 'Whether the account menu marks a week of release notes as new until the person opens it, as `{ enabled }`.',
    method: 'GET',
    path: '/api/release-notes/notice-preference',
    load: () => import('@/app/api/release-notes/notice-preference/route'),
  },
  {
    name: 'release-summary-notice-set',
    domain: 'organization',
    summary: 'Turn the mark for new weeks of release notes on or off for the person',
    description:
      'Sets `enabled`. Turning it back on records the newest summary as seen, so the mark resumes with the next ' +
      'week published. Returns `{ enabled }`.',
    method: 'PUT',
    path: '/api/release-notes/notice-preference',
    body: releaseNoticePreferenceBodySchema,
    load: () => import('@/app/api/release-notes/notice-preference/route'),
  },
] as const satisfies readonly AgentOperation[]
