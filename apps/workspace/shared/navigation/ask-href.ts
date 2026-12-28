/** A new chat of the project with this question written in it, not sent. */
export const askHref = (projectId: string, question: string): string => `/app/projects/${encodeURIComponent(projectId)}/chat?new=1&ask=${encodeURIComponent(question)}`
