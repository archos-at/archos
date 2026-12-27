export function automationPageHref(projectId: string, taskId: string | null): string {
  const page = `/app/projects/${encodeURIComponent(projectId)}/automation`
  return taskId ? `${page}?schedule=${encodeURIComponent(taskId)}` : page
}
