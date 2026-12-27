// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { ReviewPersonView } from '@/lib/drawing-reviews/wire'
import type { MentionCandidate } from '@/lib/mentions/types'
import { reviewMentions, type MentionWords } from './review-mentions'

const words: MentionWords = {
  agentHere: 'replies here',
  becomesAssignee: 'becomes assignee',
  viaLink: 'via link',
  role: (role) => role,
}

const inRound = (personId: string, name: string, role: ReviewPersonView['role'], label: string | null, external: boolean): ReviewPersonView => ({
  personId,
  name,
  role,
  label,
  external,
  response: null,
  responseNote: null,
  respondedAt: null,
})

const person = (userId: string, name: string) => ({ userId, name, email: `${userId}@office.test`, profilePictureUrl: null })

const agent: MentionCandidate = {
  targetId: 'agent',
  person: { userId: 'agent', name: 'Agent', email: null, profilePictureUrl: null },
  isAgent: true,
  isParticipant: true,
  needsInvite: false,
}

const round = [
  inRound('user_anna', 'Anna Berger', 'drafts', null, false),
  { ...inRound('guest_jakob', 'Jakob Huber', 'responds', 'Structural', true), respondedAt: '2026-12-02T10:00:00.000Z' },
  inRound('guest_lena', 'Lena Gruber', 'responds', 'MEP', true),
  inRound('guest_andreas', 'Andreas Lang', 'follows', 'Client', true),
]

describe('the mention picker of a review without the office directory (no collaboration)', () => {
  it('offers only the round’s office people, as holders, and nobody outside it', () => {
    const mentions = reviewMentions({ agent: null, directory: null, round, namesAssignee: true }, words)
    expect(mentions.candidates.map((candidate) => [candidate.targetId, candidate.isParticipant])).toEqual([['user_anna', true]])
    expect(mentions.secondaryOf(mentions.candidates[0]!)).toBe('drafts · becomes assignee')
    expect(mentions.external).toBe(false)
  })
})

describe('the mention picker of a review (v2)', () => {
  const mentions = reviewMentions(
    { agent, directory: [person('user_miriam', 'Miriam Hofer'), person('user_anna', 'Anna Berger')], round, namesAssignee: true },
    words
  )

  it('lists the office first, who is in the round ahead, then the agent, then who is outside the office', () => {
    expect(mentions.candidates.map((candidate) => [candidate.person.name, candidate.isParticipant])).toEqual([
      ['Anna Berger', true],
      ['Miriam Hofer', true],
      ['Agent', true],
      ['Jakob Huber', false],
      ['Lena Gruber', false],
      ['Andreas Lang', false],
    ])
    expect(mentions.external).toBe(true)
  })

  it('says how each takes part, and that an outsider who has not answered yet comes in by link', () => {
    const said = Object.fromEntries(mentions.candidates.map((candidate) => [candidate.person.name, mentions.secondaryOf(candidate)]))
    expect(said).toEqual({
      'Anna Berger': 'drafts · becomes assignee',
      'Miriam Hofer': 'becomes assignee',
      Agent: 'replies here',
      'Jakob Huber': 'Structural',
      'Lena Gruber': 'MEP, via link',
      'Andreas Lang': 'Client, follows',
    })
  })

  it('keeps the email for an office colleague once someone is assigned, and has no outside group without a round', () => {
    const quiet = reviewMentions({ agent: null, directory: [person('user_miriam', 'Miriam Hofer')], round: [], namesAssignee: false }, words)
    expect(quiet.secondaryOf(quiet.candidates[0])).toBe('user_miriam@office.test')
    expect(quiet.external).toBe(false)
  })
})
