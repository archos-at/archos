import { elementsIn } from '@/lib/cad/change-selection'
import type { CadChangeRow } from '@/lib/cad/wire'
import type { ChangeOnCard } from './change-decision'
import { askedRows } from './change-table'
import { sameElement } from './plan-labels'
import type { StoryPlan } from './plan-shapes'

export interface ChangedStory {
  story: number
  storyName: string | null
  /** How many elements of it the change still holds. */
  elements: number
  needsALook: boolean
  /** Null where the story is changed and could not be drawn. */
  plan: StoryPlan | null
}

/** Every story the change reaches, from the lowest up, whether it is drawn or not. */
export function changedStories(
  { changes, picture }: Pick<ChangeOnCard, 'changes' | 'picture'>,
  kept: readonly CadChangeRow[] = changes,
  toLookAt: { elements: ReadonlySet<string>; stories?: ReadonlySet<number | null> } = { elements: new Set() }
): ChangedStory[] {
  const plans = new Map([picture?.plan, ...(picture?.furtherPlans ?? [])].flatMap((plan) => (plan && plan.story !== null ? [[plan.story, plan] as const] : [])))
  const reached = new Set([...plans.keys(), ...askedRows(changes).flatMap(({ story }) => story ?? [])])
  const rows = askedRows(kept)
  return [...reached]
    .sort((a, b) => a - b)
    .map((story) => {
      const here = rows.filter((row) => row.story === story)
      const plan = plans.get(story)
      return {
        story,
        storyName: plan?.storyName ?? null,
        elements: elementsIn(here),
        needsALook: Boolean(toLookAt.stories?.has(story)) || here.some(({ guid }) => guid !== null && toLookAt.elements.has(sameElement(guid))),
        plan: plan?.shapes.length ? plan : null,
      }
    })
}
