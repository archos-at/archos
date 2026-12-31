import type { features } from '@/i18n/dictionaries/en/features'
import type { AnswerKind } from '@/lib/conversations/message-answer-meta'
import type { SourceKind } from '@/lib/source-kinds'
import type { AnswerCard } from '@/shared/cards/schemas'
import { DOCUMENT_WRITE_PERMISSIONS } from '@/lib/authz/folder-access-rule'
import type { Feature, Nothing } from './feature'
import type { FEATURES, FeatureId } from './map'

export interface SettledAnswer {
  readonly inProject: boolean
  readonly kind?: AnswerKind
  readonly length: number
  readonly cards: ReadonlySet<AnswerCard['type']>
  readonly ofAutomation: boolean
  /** Symbols counted on a page of a PDF: the surest sign that the page is a plan. */
  readonly countedOnPlan: boolean
  readonly cites: ReadonlySet<SourceKind>
  readonly confidence?: 'low' | 'medium' | 'high'
}

type OperationOf<Id extends FeatureId> = (typeof FEATURES)[Id] extends { readonly operations: readonly (infer Name)[] } ? Name : never

interface OfferOf<Id extends FeatureId> {
  readonly feature: Id
  readonly through: OperationOf<Id>
  readonly opens: 'ask' | 'hand-over'
  readonly needs?: Feature['needs']
  readonly fits: (answer: SettledAnswer) => boolean
}

type AnyOffer = { [Id in FeatureId]: OfferOf<Id> }[FeatureId]

const showsAny = (answer: SettledAnswer, ...types: AnswerCard['type'][]): boolean => types.some((type) => answer.cards.has(type))

const FILE_NOTE_MIN_CHARS = 900

export const OFFERS = [
  {
    feature: 'docs.measure_rooms',
    through: 'document-rooms-read',
    opens: 'ask',
    fits: (answer) => answer.countedOnPlan && !answer.cites.has('measurement'),
  },
  {
    feature: 'model.check',
    through: 'bim-check-list',
    opens: 'ask',
    fits: (answer) => showsAny(answer, 'ifc_schedule', 'ifc_element', 'ifc_viewer'),
  },
  {
    feature: 'automation.tasks',
    through: 'task-create',
    opens: 'ask',
    needs: ['project:skills:manage'],
    fits: (answer) => answer.inProject && !answer.ofAutomation && !showsAny(answer, 'task_created') && (answer.kind === 'work' || answer.cites.has('web')),
  },
  {
    feature: 'docs.annotations',
    through: 'project-issue-create',
    opens: 'hand-over',
    needs: ['project:documents:write'],
    fits: (answer) => answer.inProject && (answer.kind === 'ruling' || answer.confidence === 'low' || showsAny(answer, 'revision_compare')),
  },
  {
    feature: 'docs.agent_authored',
    through: 'conversation-draft-file',
    opens: 'ask',
    needs: DOCUMENT_WRITE_PERMISSIONS,
    fits: (answer) =>
      answer.inProject && answer.kind === 'walkthrough' && answer.length > FILE_NOTE_MIN_CHARS && !showsAny(answer, 'document_draft', 'page'),
  },
] as const satisfies readonly AnyOffer[]

export type Offer = (typeof OFFERS)[number]
export type OfferedFeature = Offer['feature']

export interface OfferStanding {
  readonly shownUnder: readonly string[]
  readonly taken: boolean
}

export const NEVER_OFFERED: OfferStanding = { shownUnder: [], taken: false }
export const SHOWN_AT_MOST = 3

export interface Reader {
  readonly held: ReadonlySet<OfferedFeature>
  readonly standing: Readonly<Partial<Record<OfferedFeature, OfferStanding>>>
}

/** One offer at most. It stays where it stood, and is new only under the last answer of a thread. */
export function offerUnder(answer: SettledAnswer, at: { messageId: string; last: boolean }, reader: Reader): Offer | undefined {
  return OFFERS.find(({ feature, fits }) => {
    const { shownUnder, taken } = reader.standing[feature] ?? NEVER_OFFERED
    const open = !taken && (shownUnder.includes(at.messageId) || (at.last && shownUnder.length < SHOWN_AT_MOST))
    return open && reader.held.has(feature) && fits(answer)
  })
}

export const preferenceOf = (feature: OfferedFeature): `offer:${OfferedFeature}` => `offer:${feature}`

/** Two devices each know a part of what was offered: every showing counts, and what was taken once stays taken. */
export function withStandingsJoined(stored: Readonly<Record<string, unknown>>, patch: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const before = standingFrom(stored)
  const joined = Object.entries(standingFrom(patch)).map(([feature, { shownUnder, taken }]) => {
    const known = before[feature as OfferedFeature] ?? NEVER_OFFERED
    return [preferenceOf(feature as OfferedFeature), { shownUnder: [...new Set([...known.shownUnder, ...shownUnder])], taken: known.taken || taken }]
  })
  return { ...patch, ...Object.fromEntries(joined) }
}

export function standingFrom(prefs: Readonly<Record<string, unknown>>): Partial<Record<OfferedFeature, OfferStanding>> {
  return Object.fromEntries(
    OFFERS.flatMap(({ feature }) => {
      const stored = prefs[preferenceOf(feature)]
      if (typeof stored !== 'object' || stored === null) return []
      const { shownUnder, taken } = stored as { shownUnder?: unknown; taken?: unknown }
      const under = Array.isArray(shownUnder) ? shownUnder.filter((id): id is string => typeof id === 'string') : []
      return [[feature, { shownUnder: under, taken: taken === true }]]
    }),
  )
}

type CopyOf<Dictionary> = { [Area in keyof Dictionary & string]: `${Area}.${keyof Dictionary[Area] & string}` }[keyof Dictionary & string]

export type EveryOfferIsWorded = Nothing<Exclude<OfferedFeature, CopyOf<typeof features.offers>>>
export type EveryWordingIsOfAnOffer = Nothing<Exclude<CopyOf<typeof features.offers>, OfferedFeature>>
