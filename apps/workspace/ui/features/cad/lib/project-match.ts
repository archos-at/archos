import type { ProjectListItem } from '@/adapters/api/projects-client'

const words = (name: string): string[] =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/\.pl[an]$/, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 1)

/** What a person would call the project a file belongs to: "Lindengasse_12.pln" is "Lindengasse 12". */
export const projectNameFrom = (model: string): string =>
  model
    .replace(/\.pl[an]$/i, '')
    .replace(/[_\s]+/g, ' ')
    .trim()

export function likeness(model: string, project: string): number {
  const a = new Set(words(model))
  const b = new Set(words(project))
  if (a.size === 0 || b.size === 0) return 0
  const same = [...a].filter((word) => b.has(word)).length
  return (2 * same) / (a.size + b.size)
}

const LIKELY = 0.5

export function rankProjects(
  modelName: string,
  projects: readonly ProjectListItem[],
  query: string
): { likely: ProjectListItem | null; rest: ProjectListItem[] } {
  const wanted = words(query)
  if (wanted.length > 0 || query.trim() !== '') {
    const needle = query.trim().toLowerCase()
    return {
      likely: null,
      rest: projects.filter(
        (project) =>
          project.name.toLowerCase().includes(needle) ||
          (wanted.length > 0 &&
            wanted.every((word) => words(project.name).some((own) => own.startsWith(word))))
      ),
    }
  }
  const ranked = projects
    .map((project) => ({ project, score: likeness(modelName, project.name) }))
    .sort((a, b) => b.score - a.score)
  const [best, second] = ranked
  const likely =
    best && best.score >= LIKELY && best.score > (second?.score ?? 0) ? best.project : null
  return { likely, rest: projects.filter((project) => project.id !== likely?.id) }
}
