export interface AutomationHrefs {
  tasks: string
  recommended: string
  setUp: (templateId: string) => string
}

export function automationHrefs(projectId: string, basePath?: string): AutomationHrefs {
  const tasks = basePath ?? `/app/projects/${encodeURIComponent(projectId)}/automation`
  return {
    tasks,
    recommended: `${tasks}/recommended`,
    setUp: (templateId) => `${tasks}?template=${encodeURIComponent(templateId)}`,
  }
}
