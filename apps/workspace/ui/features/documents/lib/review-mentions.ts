import type { DirectoryPerson, MentionCandidate } from '@/lib/mentions/types'
import type { ReviewRole } from '@/lib/drawing-reviews/roles'
import { isGuestId, type ReviewPersonView } from '@/lib/drawing-reviews/wire'

export interface MentionWords {
  agentHere: string
  becomesAssignee: string
  viaLink: string
  role: (role: ReviewRole) => string
}

export interface ReviewMentions {
  candidates: MentionCandidate[]
  secondaryOf: (candidate: MentionCandidate) => string | null
  external: boolean
}

const asPerson = (person: ReviewPersonView): DirectoryPerson => ({ userId: person.personId, name: person.name, email: null, profilePictureUrl: null })

const candidateOf = (person: DirectoryPerson, isParticipant: boolean): MentionCandidate => ({
  targetId: person.userId,
  person,
  isAgent: false,
  isParticipant,
  needsInvite: false,
})

/** v2: the office first, round people ahead of the rest, then who is outside the office; without a directory, only the round's office people. */
export function reviewMentions(
  {
    agent,
    directory,
    round,
    namesAssignee,
  }: { agent: MentionCandidate | null; directory: readonly DirectoryPerson[] | null; round: readonly ReviewPersonView[]; namesAssignee: boolean },
  words: MentionWords
): ReviewMentions {
  const inRound = new Map(round.map((person) => [person.personId, person]))
  const office =
    directory === null
      ? round.filter((person) => !isGuestId(person.personId)).map(asPerson)
      : [...directory].sort((a, b) => Number(inRound.has(b.userId)) - Number(inRound.has(a.userId)))
  const listed = new Set((directory ?? []).map((each) => each.userId))
  const outside = round
    .filter((person) => directory !== null && person.external && !listed.has(person.personId))
    .map((person) => candidateOf(asPerson(person), false))
  const candidates = [...office.map((person) => candidateOf(person, true)), ...(agent ? [agent] : []), ...outside]

  const secondaryOf = (candidate: MentionCandidate): string | null => {
    if (candidate.isAgent) return words.agentHere
    const person = inRound.get(candidate.targetId)
    if (!candidate.isParticipant) {
      if (!person) return null
      const parts = [person.label ?? words.role(person.role)]
      if (person.role === 'follows' && person.label) parts.push(words.role('follows'))
      else if (isGuestId(person.personId) && !person.respondedAt) parts.push(words.viaLink)
      return parts.join(', ')
    }
    const parts = [person ? (person.label ?? words.role(person.role)) : null, namesAssignee ? words.becomesAssignee : null]
    const said = parts.filter(Boolean).join(' · ')
    return said || candidate.person.email
  }

  return { candidates, secondaryOf, external: outside.length > 0 }
}
