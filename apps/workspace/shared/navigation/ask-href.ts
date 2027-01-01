/** A new chat of the project, or without one of the person's own, with this question written in it, not sent. */
export const askHref = (projectId: string | null, question: string): string =>
  `${projectId === null ? '/app/personal' : `/app/projects/${encodeURIComponent(projectId)}`}/chat?new=1&ask=${encodeURIComponent(question)}`
