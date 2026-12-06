export function skillsHrefFor(projectId: string, query: { tab?: string; skill?: string }): string | null {
  if (query.tab !== 'skills' && !query.skill) return null
  const base = `/app/projects/${encodeURIComponent(projectId)}/settings/skills`
  return query.skill ? `${base}?skill=${encodeURIComponent(query.skill)}` : base
}
