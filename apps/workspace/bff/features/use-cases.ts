import type { features } from '@/i18n/dictionaries/en/features'
import type { Nothing } from './feature'
import type { FeatureId } from './map'

/** What an architect wants to get done, with the features that help, in the order they are used. */
export const USE_CASES = {
  'set-up-project': [
    'projects.overview',
    'projects.setup',
    'docs.project_files',
    'projects.members',
    'projects.settings',
    'office.appearance',
  ],
  'plan-review': ['docs.preview', 'docs.ask_on_plan', 'docs.measure', 'docs.annotations', 'docs.versions'],
  'law-question': [
    'chat.ask',
    'knowledge.law',
    'knowledge.office_norms',
    'chat.sources',
    'chat.similar_passages',
    'knowledge.web',
    'projects.decisions',
  ],
  'room-areas': ['docs.measure_scale', 'docs.measure_rooms', 'model.tables'],
  'meeting-follow-up': [
    'docs.review_meetings',
    'docs.annotations',
    'docs.decisions',
    'team.mentions_assignments',
    'docs.agent_authored',
  ],
  'project-mail': ['mail.address', 'mail.archive_import', 'mail.inbox', 'mail.parties', 'mail.topics'],
  'find-document': [
    'docs.search',
    'docs.project_files',
    'docs.office_shelf',
    'docs.personal_shelf',
    'docs.preview',
    'docs.download',
  ],
  'model-check': ['model.viewer', 'model.check', 'model.marks', 'model.in_chat', 'model.cad'],
  'write-document': [
    'chat.attachments',
    'chat.research',
    'chat.views',
    'docs.agent_authored',
    'docs.pages',
    'office.appearance',
    'chat.export',
  ],
  'hand-over-work': [
    'automation.tasks',
    'automation.skills',
    'chat.skills',
    'chat.proposals',
    'docs.filing',
    'team.inbox',
    'agents.own_agents',
  ],
  'keep-knowledge': ['memory.project', 'memory.personal', 'docs.decisions', 'docs.office_shelf', 'automation.skills'],
  'work-as-team': ['team.sharing', 'team.mentions_assignments', 'team.inbox', 'team.push'],
  'run-office': ['office.admin', 'person.connectors', 'projects.usage', 'office.appearance', 'knowledge.office_norms'],
} as const satisfies Record<string, readonly [FeatureId, ...FeatureId[]]>

export type UseCaseId = keyof typeof USE_CASES

export const SERVES_NO_USE_CASE = {
  'chat.feedback': 'tells the team how good an answer was',
  'chat.dictation': 'a way to type, in every use case that starts in the chat',
  'docs.bin': 'takes back a deletion',
  'person.profile': 'settings',
  'person.whats_new': 'tells what changed in the product',
  'person.onboarding': 'shows the product once',
  'person.product_feedback': 'reaches the team behind the product',
} as const satisfies Partial<Record<FeatureId, string>>

type Served = (typeof USE_CASES)[UseCaseId][number]

export type EveryFeatureServesAUseCase = Nothing<Exclude<FeatureId, Served | keyof typeof SERVES_NO_USE_CASE>>
export type NoFeatureDoesBoth = Nothing<Served & keyof typeof SERVES_NO_USE_CASE>
export type EveryUseCaseIsNamed = Nothing<Exclude<UseCaseId, keyof typeof features.useCases>>
export type EveryNameIsOfAUseCase = Nothing<Exclude<keyof typeof features.useCases, UseCaseId>>
