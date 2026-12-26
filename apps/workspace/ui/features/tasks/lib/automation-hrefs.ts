export interface AutomationHrefs {
  tasks: string
  recommended: string
  setUp: (templateId: string) => string
  task: (taskId: string) => string
}

export function automationHrefs(projectId: string, basePath?: string): AutomationHrefs {
  const tasks = basePath ?? `/app/projects/${encodeURIComponent(projectId)}/automation`
  const recommended = `${tasks}/recommended`
  return {
    tasks,
    recommended,
    setUp: (templateId) => `${recommended}?template=${encodeURIComponent(templateId)}`,
    task: (taskId) => `${tasks}?schedule=${encodeURIComponent(taskId)}`,
  }
}
