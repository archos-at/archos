import type { DecisionSourceView } from '@/lib/project-decisions/wire'

/** A source without a state is words alone, such as "Telefonat". */
export const attachedTo = (sources: readonly DecisionSourceView[]): DecisionSourceView[] => sources.filter(({ state }) => state !== null)
