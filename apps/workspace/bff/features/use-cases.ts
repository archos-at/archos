import type { features } from '@/i18n/dictionaries/en/features'
import type { Nothing } from './feature'
import type { FeatureId } from './map'

/**
 * What an office gets done, with the features that help, in the order they are used. Kept wide on purpose: a new
 * feature joins one of these. The first that names a feature is where its page belongs.
 */
export const USE_CASES = {
  'run-project': [
    'projects.overview',
    'projects.setup',
    'projects.members',
    'projects.settings',
    'docs.review_meetings',
    'docs.annotations',
    'docs.decisions',
    'projects.usage',
  ],
  'plans-and-models': [
    'docs.preview',
    'docs.ask_on_plan',
    'docs.measure',
    'docs.measure_scale',
    'docs.measure_rooms',
    'docs.annotations',
    'docs.plan_rounds',
    'docs.review_guests',
    'docs.versions',
    'model.viewer',
    'model.tables',
    'model.check',
    'model.marks',
    'model.in_chat',
    'model.cad',
  ],
  'create-documents': [
    'chat.ask',
    'chat.attachments',
    'docs.pages',
    'docs.agent_authored',
    'chat.views',
    'office.appearance',
    'chat.export',
    'docs.download',
  ],
  'hand-over-work': [
    'chat.ask',
    'automation.tasks',
    'automation.skills',
    'chat.skills',
    'chat.proposals',
    'docs.filing',
    'person.connectors',
    'agents.own_agents',
  ],
  'files-and-mail': [
    'docs.project_files',
    'docs.search',
    'docs.filing',
    'mail.inbox',
    'mail.address',
    'mail.parties',
    'mail.topics',
    'mail.archive_import',
    'docs.office_shelf',
    'docs.personal_shelf',
    'docs.bin',
  ],
  'work-together': [
    'team.sharing',
    'team.mentions_assignments',
    'docs.plan_rounds',
    'docs.review_guests',
    'team.inbox',
    'team.push',
    'projects.members',
    'docs.annotations',
    'docs.review_meetings',
  ],
  'find-answers': [
    'chat.ask',
    'chat.sources',
    'docs.search',
    'chat.similar_passages',
    'knowledge.web',
    'knowledge.office_norms',
    'knowledge.law',
  ],
  'run-office': [
    'office.admin',
    'office.appearance',
    'memory.project',
    'memory.personal',
    'docs.office_shelf',
    'knowledge.office_norms',
    'automation.skills',
    'projects.usage',
  ],
} as const satisfies Record<string, readonly [FeatureId, ...FeatureId[]]>

export type UseCaseId = keyof typeof USE_CASES

export const USE_CASE_IDS = Object.keys(USE_CASES) as UseCaseId[]

export const featuresFor = (id: UseCaseId): readonly FeatureId[] => USE_CASES[id]
export const useCasesOf = (id: FeatureId): UseCaseId[] => USE_CASE_IDS.filter((useCase) => featuresFor(useCase).includes(id))

export const SERVES_NO_USE_CASE = {
  'chat.feedback': 'tells the team how good an answer was',
  'chat.dictation': 'a way to type, in every use case that starts in the chat',
  'chat.research': 'retired; its page still opens the reports written before',
  'person.profile': 'settings',
  'person.help': 'explains the others',
  'person.whats_new': 'tells what changed in the product',
  'person.onboarding': 'shows the product once',
  'person.product_feedback': 'reaches the team behind the product',
} as const satisfies Partial<Record<FeatureId, string>>

type Served = (typeof USE_CASES)[UseCaseId][number]

export type EveryFeatureServesAUseCase = Nothing<Exclude<FeatureId, Served | keyof typeof SERVES_NO_USE_CASE>>
export type NoFeatureDoesBoth = Nothing<Served & keyof typeof SERVES_NO_USE_CASE>
export type EveryUseCaseIsNamed = Nothing<Exclude<UseCaseId, keyof typeof features.useCases>>
export type EveryNameIsOfAUseCase = Nothing<Exclude<keyof typeof features.useCases, UseCaseId>>
