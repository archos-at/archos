export const ME = 'me'

export const userIdOf = (named: string, session: { readonly userId: string }): string => (named === ME ? session.userId : named)

export const withAssigneeNamed = <T extends { assigneeUserId?: string | null }>(input: T, session: { readonly userId: string }): T =>
  input.assigneeUserId ? { ...input, assigneeUserId: userIdOf(input.assigneeUserId, session) } : input
