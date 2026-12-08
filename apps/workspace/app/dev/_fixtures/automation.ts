import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'
import { ARCHOS_TEMPLATES } from '@/lib/task-templates/catalog'
import type { TaskTemplateView } from '@/lib/task-templates/wire'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'

export const AUTOMATION_PROJECT_ID = 'p1'

const now = new Date('2026-12-08T10:42:00+01:00')
const daysAgo = (days: number, hour = 10, minute = 0): string => {
  const at = new Date(now)
  at.setDate(at.getDate() - days)
  at.setHours(hour, minute, 0, 0)
  return at.toISOString()
}

const doc = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export const FIXTURE_DOCUMENTS = [
  { id: doc(1), name: 'Raumliste_Einreichung_V3.xlsx', updatedAt: daysAgo(87) },
  { id: doc(2), name: 'Raumliste_Ausführung_V4.pdf', updatedAt: daysAgo(10) },
  { id: doc(3), name: 'Raumliste_Entwurf_V2.xlsx', updatedAt: daysAgo(188) },
  { id: doc(4), name: 'Raumbuch_TGA_Stand_11.pdf', updatedAt: daysAgo(17) },
  { id: doc(5), name: 'Flächenaufstellung_Nutzfläche.xlsx', updatedAt: daysAgo(10) },
  { id: doc(6), name: 'B_GR_EG_Index_E.pdf', updatedAt: daysAgo(0, 8) },
  { id: doc(7), name: 'B_GR_OG1_Index_D.pdf', updatedAt: daysAgo(0, 8) },
  { id: doc(8), name: 'B_SN_AA_Index_B.pdf', updatedAt: daysAgo(14) },
  { id: doc(9), name: 'Brandschutzkonzept_B_v3.pdf', updatedAt: daysAgo(0, 7) },
  { id: doc(10), name: 'Planliste_Einreichung.xlsx', updatedAt: daysAgo(3) },
]

export const FIXTURE_OFFICE_DOCUMENTS = [
  { id: doc(101), name: 'Büro-Richtlinie Planbezeichnung 2025.pdf', updatedAt: daysAgo(120) },
  { id: doc(102), name: 'Büro-Standard Raumbuch.docx', updatedAt: daysAgo(300) },
]

export const FIXTURE_NORMS = [
  { id: 'oib-rl-1-6-2023', short: 'OIB-RL 1–6 (2023)', title: 'OIB-Richtlinien 1 bis 6, Ausgabe 2023' },
  { id: 'oib-rl-2-2023', short: 'OIB-RL 2 Brandschutz (2023)', title: 'OIB-Richtlinie 2: Brandschutz' },
  { id: 'oib-rl-4-2023', short: 'OIB-RL 4 Nutzungssicherheit (2023)', title: 'OIB-Richtlinie 4: Nutzungssicherheit und Barrierefreiheit' },
  { id: 'bo-wien', short: 'Bauordnung Wien', title: 'Bauordnung für Wien' },
  { id: 'oenorm-b-1800', short: 'ÖNORM B 1800', title: 'Ermittlung von Flächen und Rauminhalten von Bauwerken' },
]

export const FIXTURE_TEMPLATES: TaskTemplateView[] = [
  ...ARCHOS_TEMPLATES,
  {
    id: '7e0f0b2c-0000-4000-8000-000000000001',
    source: 'office',
    name: 'Topo-Liste abgleichen',
    description: null,
    category: 'compare',
    skillName: 'listen-abgleich',
    prompt: '/listen-abgleich Gleiche die Topo-Listen der Grundlage ab: Top, Fläche, Nutzung.',
    grounding: { minDocuments: 2, guideline: 'none', guidelines: [] },
    cadence: 'manual',
    scheduleCron: null,
    createdByName: 'M. Gerner',
    createdAt: daysAgo(30),
  },
]

const groundingView = (
  ids: number[],
  guidelines: TaskGroundingView['guidelines'],
  labels: Record<number, string> = {},
  base = 'a',
): TaskGroundingView => ({
  documents: ids.map((n) => ({
    documentId: doc(n),
    name: FIXTURE_DOCUMENTS.find((row) => row.id === doc(n))?.name ?? `Datei ${n}`,
    current: { versionId: `v-${n}-${labels[n] ?? base}`, versionNumber: 2, versionLabel: labels[n] ?? 'V2', versionAt: daysAgo(0, 8) },
  })),
  guidelines,
})

const snapshot = (ids: number[], version: string, at: string, guidelines: GroundingSnapshot['guidelines']): GroundingSnapshot => ({
  documents: ids.map((n) => ({
    documentId: doc(n),
    name: FIXTURE_DOCUMENTS.find((row) => row.id === doc(n))?.name ?? `Datei ${n}`,
    versionId: `v-${n}-${version}`,
    versionNumber: 1,
    versionLabel: version,
    versionAt: at,
  })),
  guidelines,
})

const OIB2 = { kind: 'norm' as const, id: 'oib-rl-2-2023', label: 'OIB-RL 2 Brandschutz (2023)' }
const OIB4 = { kind: 'norm' as const, id: 'oib-rl-4-2023', label: 'OIB-RL 4 Nutzungssicherheit (2023)' }

const taskBase = {
  projectId: AUTOMATION_PROJECT_ID,
  output: 'chat' as const,
  dataSources: null,
  templateId: null,
  enabled: true,
  scheduleCron: null,
  scheduleTimezone: 'Europe/Vienna',
  dueAt: null,
  nextRunAt: null,
  createdBy: 'user_tb',
  createdAt: daysAgo(40),
  updatedAt: daysAgo(1),
}

export function fixtureTasks(): TaskView[] {
  return [
    {
      ...taskBase,
      id: 't-oib',
      name: 'Bauteil B gegen OIB-RL 2 und 4',
      prompt: 'Prüfe die Pläne von Bauteil B gegen die gewählten Richtlinien. Nenne jeden Befund mit Fundstelle.',
      skillName: null,
      grounding: groundingView([6, 7, 8, 9], [OIB2, OIB4], { 6: 'Index E', 7: 'Index D', 9: 'v3' }, 'b'),
      pinnedAt: daysAgo(5),
      lastRunAt: daysAgo(0, 9, 12),
    },
    {
      ...taskBase,
      id: 't-raumliste',
      name: 'Raumliste V3 mit V4 abgleichen',
      prompt: FIXTURE_TEMPLATES[0].prompt,
      skillName: 'listen-abgleich',
      templateId: 'archos:compare-files',
      grounding: groundingView([1, 2], []),
      pinnedAt: daysAgo(3),
      lastRunAt: daysAgo(0, 10, 42),
    },
    {
      ...taskBase,
      id: 't-plannummern',
      name: 'Plannummern und Indizes',
      prompt:
        '/listen-abgleich Gleiche die Planliste mit den Planköpfen der gewählten Pläne ab: Plannummer, Index, Maßstab und Datum. Melde jede Abweichung mit Fundstelle.',
      skillName: 'listen-abgleich',
      templateId: 'archos:compare-files',
      scheduleCron: '0 7 * * 1',
      grounding: groundingView([10, 6, 7], [], { 6: 'Index E', 7: 'Index D' }, 'old'),
      pinnedAt: daysAgo(2),
      lastRunAt: daysAgo(1, 7),
    },
    {
      ...taskBase,
      id: 't-wochenbericht',
      name: 'Wochenbericht Projekt',
      prompt: 'Fasse die neuen Dateien, offenen Punkte und Fristen der Woche zusammen.',
      skillName: null,
      scheduleCron: '0 16 * * 5',
      grounding: null,
      pinnedAt: null,
      lastRunAt: daysAgo(3, 16),
    },
    {
      ...taskBase,
      id: 't-topo',
      name: 'Topo-Liste abgleichen',
      prompt: FIXTURE_TEMPLATES[1].prompt,
      skillName: 'listen-abgleich',
      templateId: FIXTURE_TEMPLATES[1].id,
      grounding: groundingView([1, 5, 4], []),
      pinnedAt: null,
      lastRunAt: daysAgo(17),
    },
  ]
}

const runBase = {
  kind: 'chat' as const,
  goal: null,
  review: null,
  reviewReason: null,
  filedDocumentId: null,
  conversationId: null,
  runMessageId: null,
  trigger: 'manual' as const,
  requesterUserId: 'user_tb',
  error: null,
}

export function fixtureRuns(): TaskRunView[] {
  return [
    { ...runBase, id: 'r-raum-1', taskId: 't-raumliste', title: 'Raumliste V3 mit V4 abgleichen', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(0, 10, 42), finishedAt: daysAgo(0, 10, 45), grounding: snapshot([1, 2], 'a', daysAgo(10), []) },
    { ...runBase, id: 'r-oib-4', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(0, 9, 12), finishedAt: daysAgo(0, 9, 20), grounding: snapshot([6, 7, 8, 9], 'b', daysAgo(0, 8), [OIB2, OIB4]) },
    { ...runBase, id: 'r-oib-3', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'J. Wolf', createdAt: daysAgo(7, 14, 40), finishedAt: daysAgo(7, 14, 52), grounding: snapshot([6, 7, 8, 9], 'a', daysAgo(7), [OIB2, OIB4]) },
    { ...runBase, id: 'r-oib-2', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(10, 10, 5), finishedAt: daysAgo(10, 10, 15), grounding: snapshot([6, 7, 8], 'a', daysAgo(10), [OIB2]) },
    { ...runBase, id: 'r-oib-1', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'failed', requesterName: 'T. Baumeister', createdAt: daysAgo(17, 16, 22), finishedAt: daysAgo(17, 16, 30), error: 'Der Lauf wurde abgebrochen.', grounding: snapshot([6, 7, 8], 'a', daysAgo(17), [OIB2]) },
    { ...runBase, id: 'r-plan-1', taskId: 't-plannummern', title: 'Plannummern und Indizes', status: 'succeeded', trigger: 'schedule', requesterName: 'T. Baumeister', createdAt: daysAgo(1, 7), finishedAt: daysAgo(1, 7, 6), grounding: snapshot([10, 6, 7], 'old', daysAgo(3), []) },
    { ...runBase, id: 'r-week-1', taskId: 't-wochenbericht', title: 'Wochenbericht Projekt', status: 'succeeded', trigger: 'schedule', requesterName: 'T. Baumeister', createdAt: daysAgo(3, 16), finishedAt: daysAgo(3, 16, 4), grounding: null },
    { ...runBase, id: 'r-topo-1', taskId: 't-topo', title: 'Topo-Liste abgleichen', status: 'succeeded', requesterName: 'M. Gerner', createdAt: daysAgo(17), finishedAt: daysAgo(17, 10, 3), grounding: snapshot([1, 5, 4], 'a', daysAgo(20), []) },
  ]
}

export function installAutomationShim(): void {
  if (typeof window === 'undefined') return
  const w = window as unknown as { __automationShim?: boolean }
  if (w.__automationShim) return
  w.__automationShim = true
  let tasks = fixtureTasks()
  let runs = fixtureRuns()
  let templates = [...FIXTURE_TEMPLATES]
  const real = window.fetch.bind(window)

  const json = (body: unknown, status = 200) => Response.json(body, { status })

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = new URL(raw, window.location.origin)
    const method = (init?.method ?? 'GET').toUpperCase()
    const path = url.pathname
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

    if (path === '/api/v1/data_sources') return json({ data_sources: [] })
    if (path === '/api/norms') {
      const q = (url.searchParams.get('topic') ?? '').toLowerCase()
      return json({ norms: FIXTURE_NORMS.filter((norm) => !q || `${norm.short} ${norm.title}`.toLowerCase().includes(q)), nextCursor: null })
    }
    if (path === '/api/documents') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase()
      const rows = url.searchParams.get('scope') === 'office_shelf' ? FIXTURE_OFFICE_DOCUMENTS : FIXTURE_DOCUMENTS
      return json({
        documents: rows
          .filter((row) => !q || row.name.toLowerCase().includes(q))
          .map((row) => ({ id: row.id, filename: row.name, displayName: null, updatedAt: row.updatedAt })),
      })
    }
    if (!path.startsWith(`/api/projects/${AUTOMATION_PROJECT_ID}/`)) return real(input, init)
    const rest = path.slice(`/api/projects/${AUTOMATION_PROJECT_ID}/`.length).split('/')

    if (rest[0] === 'task-templates') return json({ templates })
    if (rest[0] === 'runs') {
      const taskId = url.searchParams.get('taskId')
      const rows = runs
        .filter((run) => !taskId || run.taskId === taskId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      return json({ runs: rows, nextCursor: null })
    }
    if (rest[0] !== 'tasks') return real(input, init)

    if (rest.length === 1 && method === 'GET') return json({ tasks, nextCursor: null })
    if (rest.length === 1 && method === 'POST') {
      const grounding = body.grounding as { documents: { documentId: string; name: string }[]; guidelines: TaskGroundingView['guidelines'] } | null
      const created: TaskView = {
        ...taskBase,
        id: `t-${Date.now()}`,
        name: String(body.name),
        prompt: String(body.prompt),
        skillName: null,
        templateId: (body.templateId as string | undefined) ?? null,
        scheduleCron: (body.scheduleCron as string | null) ?? null,
        grounding: grounding
          ? { documents: grounding.documents.map((d) => ({ ...d, current: { versionId: `v-${d.documentId}`, versionNumber: 1, versionLabel: 'V1', versionAt: new Date().toISOString() } })), guidelines: grounding.guidelines }
          : null,
        pinnedAt: null,
        lastRunAt: null,
        createdAt: new Date().toISOString(),
      }
      tasks = [created, ...tasks]
      return json({ task: created }, 201)
    }
    const task = tasks.find((row) => row.id === rest[1])
    if (!task) return json({ error: 'Task not found' }, 404)

    if (rest[2] === 'pin') {
      const next = { ...task, pinnedAt: method === 'PUT' ? new Date().toISOString() : null }
      tasks = tasks.map((row) => (row.id === task.id ? next : row))
      return json(next)
    }
    if (rest[2] === 'template') {
      const template: TaskTemplateView = {
        id: `office-${Date.now()}`,
        source: 'office',
        name: task.name,
        description: null,
        category: 'compare',
        skillName: task.skillName,
        prompt: task.prompt,
        grounding: { minDocuments: task.grounding?.documents.length ?? 0, guideline: task.grounding?.guidelines.length ? 'optional' : 'none', guidelines: task.grounding?.guidelines ?? [] },
        cadence: task.scheduleCron ? 'recurring' : 'manual',
        scheduleCron: task.scheduleCron,
        createdByName: 'T. Baumeister',
        createdAt: new Date().toISOString(),
      }
      templates = [...templates, template]
      return json({ template }, 201)
    }
    if (rest[2] === 'run') {
      const from = runs.find((run) => run.id === body.fromRunId)
      const moved =
        body.mode === 'exact' && from?.grounding
          ? from.grounding.documents.filter(
              (d) => task.grounding?.documents.find((now) => now.documentId === d.documentId)?.current?.versionId !== d.versionId,
            )
          : []
      if (moved.length > 0) {
        return json({ error: 'The run read versions that are no longer current', code: 'BASIS_MOVED' }, 409)
      }
      const grounding: GroundingSnapshot | null =
        body.mode === 'exact' && from?.grounding
          ? from.grounding
          : task.grounding
            ? {
                documents: task.grounding.documents.map((d) => ({
                  documentId: d.documentId,
                  name: d.name,
                  versionId: d.current?.versionId ?? null,
                  versionNumber: d.current?.versionNumber ?? null,
                  versionLabel: d.current?.versionLabel ?? null,
                  versionAt: d.current?.versionAt ?? null,
                })),
                guidelines: task.grounding.guidelines,
              }
            : null
      const run: TaskRunView = {
        ...runBase,
        id: `r-${Date.now()}`,
        taskId: task.id,
        title: task.name,
        status: 'running',
        requesterName: 'T. Baumeister',
        createdAt: new Date().toISOString(),
        finishedAt: null,
        grounding,
      }
      runs = [run, ...runs]
      setTimeout(() => {
        runs = runs.map((row) => (row.id === run.id ? { ...row, status: 'succeeded', finishedAt: new Date().toISOString() } : row))
      }, 4000)
      tasks = tasks.map((row) => (row.id === task.id ? { ...row, lastRunAt: run.createdAt } : row))
      return json({ run }, 201)
    }
    if (method === 'PATCH') {
      const next = { ...task, name: String(body.name ?? task.name), prompt: String(body.prompt ?? task.prompt) }
      tasks = tasks.map((row) => (row.id === task.id ? next : row))
      return json(next)
    }
    if (method === 'DELETE') {
      tasks = tasks.filter((row) => row.id !== task.id)
      return new Response(null, { status: 204 })
    }
    return json(task)
  }
}
