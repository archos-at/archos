export interface AutomationHrefs {
  tasks: string
  recommended: string
  skills: string
  setUp: (templateId: string) => string
  task: (taskId: string) => string
}

export function automationHrefs(projectId: string, basePath?: string): AutomationHrefs {
  const project = `/app/projects/${encodeURIComponent(projectId)}`
  const tasks = basePath ?? `${project}/automation`
  const recommended = `${tasks}/recommended`
  return {
    tasks,
    recommended,
    skills: basePath ? `${basePath}/skills` : `${project}/settings/skills`,
    setUp: (templateId) => `${recommended}?template=${encodeURIComponent(templateId)}`,
    task: (taskId) => `${tasks}?schedule=${encodeURIComponent(taskId)}`,
  }
}
