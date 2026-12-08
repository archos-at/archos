export interface AutomationHrefs {
  tasks: string
  recommended: string
  skills: string
  setUp: (templateId: string) => string
}

export function automationHrefs(projectId: string, basePath?: string): AutomationHrefs {
  const project = `/app/projects/${encodeURIComponent(projectId)}`
  const tasks = basePath ?? `${project}/automation`
  return {
    tasks,
    recommended: `${tasks}/recommended`,
    skills: basePath ? `${basePath}/skills` : `${project}/settings/skills`,
    setUp: (templateId) => `${tasks}?template=${encodeURIComponent(templateId)}`,
  }
}
