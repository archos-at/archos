export const PROJECT_ISSUE_STATUSES = ['open', 'resolved', 'dismissed'] as const
export type ProjectIssueStatus = (typeof PROJECT_ISSUE_STATUSES)[number]

export const MAX_ISSUE_BODY = 2000
export const MAX_OPEN_PROJECT_ISSUES = 200
export const MAX_REPLIES_PER_ISSUE = 200

export const sameIssueText = (one: string, other: string): boolean => collapsed(one) === collapsed(other)
const collapsed = (text: string): string => text.replace(/\s+/g, ' ').trim()

export const ISSUE_REFUSAL = {
  notForTheProject: 'answer-not-for-the-project',
  assigneeCannotAnswer: 'assignee-cannot-answer',
  moved: 'issue-moved-on',
  readsOnly: 'chat-read-only',
  tooMany: 'too-many-open',
  noText: 'no-text',
  alreadyHandedOver: 'answer-already-handed-over',
} as const
