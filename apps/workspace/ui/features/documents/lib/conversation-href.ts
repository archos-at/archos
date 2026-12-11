export const conversationHref = (conversationId: string, projectId?: string | null): string =>
  projectId
    ? `/app/projects/${encodeURIComponent(projectId)}/chat?session=${encodeURIComponent(conversationId)}`
    : `/app/chat?session=${encodeURIComponent(conversationId)}`
