import type { GroundingSnapshot, TaskGroundingView } from '@/lib/tasks/grounding'
import { BUILTIN_TEMPLATES } from '@/lib/task-templates/catalog'
import type { TaskTemplateView } from '@/lib/task-templates/wire'
import type { TaskRunView, TaskView } from '@/lib/tasks/task-wire'
import type { RunLedger, RunView } from '@/lib/runs/run-ledger-types'
import type { SkillListItem } from '@/adapters/api/skills-client'

export const AUTOMATION_PROJECT_ID = 'p1'

const now = new Date('2026-12-08T10:42:00+01:00')
const daysAgo = (days: number, hour = 10, minute = 0): string => {
  const at = new Date(now)
  at.setDate(at.getDate() - days)
  at.setHours(hour, minute, 0, 0)
  return at.toISOString()
}

const nextWeekday = (weekday: number, hour: number): string => {
  const at = new Date(now)
  at.setHours(hour, 0, 0, 0)
  const ahead = (weekday - at.getDay() + 7) % 7
  at.setDate(at.getDate() + (ahead === 0 && at <= now ? 7 : ahead))
  return at.toISOString()
}

const doc = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

interface FixtureVersion {
  label: string
  at: string
}

interface FixtureDocument {
  id: string
  name: string
  folder: string
  versions: FixtureVersion[]
}

const fixtureDoc = (n: number, name: string, folder: string, versions: [string, string][]): FixtureDocument => ({
  id: doc(n),
  name,
  folder,
  versions: versions.map(([label, at]) => ({ label, at })),
})

const PROJECT_DOCUMENTS: FixtureDocument[] = [
  fixtureDoc(1, 'Raumliste_Einreichung.xlsx', 'Einreichung', [['V2', daysAgo(120)], ['V3', daysAgo(87)]]),
  fixtureDoc(2, 'Raumliste_Ausführung.pdf', 'Ausführungsplanung', [['V3', daysAgo(40)], ['V4', daysAgo(10)]]),
  fixtureDoc(3, 'Raumliste_Entwurf.xlsx', 'Entwurf', [['V2', daysAgo(188)]]),
  fixtureDoc(4, 'Raumbuch_TGA.pdf', 'Fachplaner/TGA', [['Stand 11', daysAgo(17)]]),
  fixtureDoc(5, 'Flächenaufstellung_Nutzfläche.xlsx', 'Einreichung', [['V1', daysAgo(30)], ['V2', daysAgo(10)]]),
  fixtureDoc(6, 'B_GR_EG.pdf', 'Pläne/Bauteil B', [['Index C', daysAgo(19)], ['Index D', daysAgo(11)], ['Index E', daysAgo(0, 8)]]),
  fixtureDoc(7, 'B_GR_OG1.pdf', 'Pläne/Bauteil B', [['Index B', daysAgo(19)], ['Index C', daysAgo(8)], ['Index D', daysAgo(0, 8)]]),
  fixtureDoc(8, 'B_SN_AA.pdf', 'Pläne/Bauteil B', [['Index B', daysAgo(14)]]),
  fixtureDoc(9, 'Brandschutzkonzept_B.pdf', 'Fachplaner/Brandschutz', [['v2', daysAgo(9)], ['v3', daysAgo(0, 7)]]),
  fixtureDoc(10, 'Planliste_Einreichung.xlsx', 'Einreichung', [['Stand 3', daysAgo(3)]]),
  fixtureDoc(11, 'B_GR_EG.pdf', 'Archiv/Vorabzug', [['Index A', daysAgo(60)]]),
]

const OFFICE_DOCUMENTS: FixtureDocument[] = [
  fixtureDoc(101, 'Büro-Richtlinie Planbezeichnung 2025.pdf', 'Richtlinien', [['2025', daysAgo(120)]]),
  fixtureDoc(102, 'Büro-Standard Raumbuch.docx', 'Standards', [['3', daysAgo(300)]]),
]

const latestVersion = (row: FixtureDocument): FixtureVersion => row.versions[row.versions.length - 1]

const listed = (row: FixtureDocument) => ({
  id: row.id,
  name: row.name,
  folder: row.folder,
  version: latestVersion(row).label,
  versionCount: row.versions.length,
  updatedAt: latestVersion(row).at,
})

const FIXTURE_SKILLS = [
  { name: 'listen-abgleich', description: 'Listen und Pläne Zeile für Zeile abgleichen', origin: 'platform' },
  { name: 'plan-checks', description: 'Pläne prüfen', origin: 'platform' },
]

const projectSkill = (skill: (typeof FIXTURE_SKILLS)[number]): SkillListItem => ({
  id: `skill-${skill.name}`,
  name: skill.name,
  description: skill.description,
  body: '',
  metadata: {},
  origin: 'org',
  scope: 'project',
  projectId: AUTOMATION_PROJECT_ID,
  shadowedBy: null,
  canEdit: true,
  enabled: true,
  clonedFrom: null,
  categoryId: null,
  createdAt: null,
  updatedAt: null,
})

export const FIXTURE_DOCUMENTS = PROJECT_DOCUMENTS.map(listed)
export const FIXTURE_OFFICE_DOCUMENTS = OFFICE_DOCUMENTS.map(listed)

export const FIXTURE_NORMS = [
  { id: 'oib-rl-1-6-2023', short: 'OIB-RL 1–6 (2023)', title: 'OIB-Richtlinien 1 bis 6, Ausgabe 2023' },
  { id: 'oib-rl-2-2023', short: 'OIB-RL 2 Brandschutz (2023)', title: 'OIB-Richtlinie 2: Brandschutz' },
  { id: 'oib-rl-4-2023', short: 'OIB-RL 4 Nutzungssicherheit (2023)', title: 'OIB-Richtlinie 4: Nutzungssicherheit und Barrierefreiheit' },
  { id: 'bo-wien', short: 'Bauordnung Wien', title: 'Bauordnung für Wien' },
  { id: 'oenorm-b-1800', short: 'ÖNORM B 1800', title: 'Ermittlung von Flächen und Rauminhalten von Bauwerken' },
]

const OFFICE_TOPO_TEMPLATE: TaskTemplateView = {
  id: '7e0f0b2c-0000-4000-8000-000000000001',
  source: 'office',
  name: 'Topo-Liste abgleichen',
  description: null,
  category: 'compare',
  skillName: 'listen-abgleich',
  prompt: 'Gleiche die Topo-Listen der Grundlage ab: Top, Fläche, Nutzung.',
  grounding: { minDocuments: 2, guideline: 'none', guidelines: [] },
  cadence: 'manual',
  scheduleCron: null,
  createdByName: 'M. Gerner',
  createdAt: daysAgo(30),
  canEdit: true,
  usedBy: 0,
}

const OFFICE_PLAN_STATUS_TEMPLATE: TaskTemplateView = {
  id: '7e0f0b2c-0000-4000-8000-000000000002',
  source: 'office',
  name: 'Planstand für die Bauherrensitzung',
  description: 'Welche Pläne seit der letzten Sitzung neu sind, mit Index und Datum.',
  category: 'plan-status',
  skillName: null,
  prompt: 'Liste die Pläne der Grundlage, die seit der letzten Sitzung einen neuen Index haben, mit Index und Datum.',
  grounding: { minDocuments: 1, guideline: 'none', guidelines: [] },
  cadence: 'manual',
  scheduleCron: null,
  createdByName: 'A. Huber',
  createdAt: daysAgo(12),
  canEdit: false,
  usedBy: 0,
}

export const FIXTURE_TEMPLATES: TaskTemplateView[] = [...BUILTIN_TEMPLATES, OFFICE_TOPO_TEMPLATE, OFFICE_PLAN_STATUS_TEMPLATE]

const fixtureDocument = (id: string): FixtureDocument | undefined =>
  [...PROJECT_DOCUMENTS, ...OFFICE_DOCUMENTS].find((row) => row.id === id)

const versionOf = (row: FixtureDocument, asOf: string): { version: FixtureVersion; number: number } => {
  let number = 0
  row.versions.forEach((version, index) => {
    if (version.at <= asOf) number = index
  })
  return { version: row.versions[number], number: number + 1 }
}

const versionFields = (row: FixtureDocument, asOf: string) => {
  const { version, number } = versionOf(row, asOf)
  return { versionId: `${row.id}-v${number}`, versionNumber: number, versionLabel: version.label, versionAt: version.at }
}

export const fixtureCurrentVersion = (documentId: string) => {
  const row = fixtureDocument(documentId)
  return row ? versionFields(row, new Date().toISOString()) : null
}

const groundingView = (ids: number[], guidelines: TaskGroundingView['guidelines']): TaskGroundingView => ({
  documents: ids.map((n) => {
    const row = fixtureDocument(doc(n))!
    return { documentId: row.id, name: row.name, current: versionFields(row, now.toISOString()) }
  }),
  guidelines,
})

const snapshot = (
  ids: number[],
  asOf: string,
  guidelines: GroundingSnapshot['guidelines'],
  pinnedFrom: GroundingSnapshot['pinnedFrom'] = null,
): GroundingSnapshot => ({
  documents: ids.map((n) => {
    const row = fixtureDocument(doc(n))!
    return { documentId: row.id, name: row.name, ...versionFields(row, pinnedFrom?.runAt ?? asOf) }
  }),
  guidelines,
  pinnedFrom,
})

const OIB2 = { kind: 'norm' as const, id: 'oib-rl-2-2023', label: 'OIB-RL 2 Brandschutz (2023)' }
const OIB4 = { kind: 'norm' as const, id: 'oib-rl-4-2023', label: 'OIB-RL 4 Nutzungssicherheit (2023)' }

const linkTo = (template: TaskTemplateView, follows = true): TaskView['template'] => ({
  id: template.id,
  name: template.name,
  source: template.source,
  follows,
})

const taskBase = {
  projectId: AUTOMATION_PROJECT_ID,
  output: 'chat' as const,
  dataSources: null,
  templateId: null,
  template: null,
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
      grounding: groundingView([6, 7, 8, 9], [OIB2, OIB4]),
      pinnedAt: daysAgo(5),
      lastRunAt: daysAgo(0, 9, 40),
    },
    {
      ...taskBase,
      id: 't-raumliste',
      name: 'Raumliste V3 mit V4 abgleichen',
      prompt: FIXTURE_TEMPLATES[0].prompt,
      skillName: 'listen-abgleich',
      templateId: 'builtin:compare-files',
      template: linkTo(FIXTURE_TEMPLATES[0]),
      grounding: groundingView([1, 2], []),
      pinnedAt: daysAgo(3),
      lastRunAt: daysAgo(0, 10, 42),
    },
    {
      ...taskBase,
      id: 't-plannummern',
      name: 'Plannummern und Indizes',
      prompt:
        'Gleiche die Planliste mit den Planköpfen der gewählten Pläne ab: Plannummer, Index, Maßstab und Datum. Melde jede Abweichung mit Fundstelle.',
      skillName: 'listen-abgleich',
      templateId: 'builtin:compare-files',
      template: linkTo(FIXTURE_TEMPLATES[0], false),
      scheduleCron: '0 7 * * 1',
      nextRunAt: nextWeekday(1, 7),
      grounding: groundingView([10, 6, 7], []),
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
      nextRunAt: nextWeekday(5, 16),
      grounding: null,
      pinnedAt: null,
      lastRunAt: daysAgo(3, 16),
    },
    {
      ...taskBase,
      id: 't-topo',
      name: 'Topo-Liste abgleichen',
      prompt: OFFICE_TOPO_TEMPLATE.prompt,
      skillName: 'listen-abgleich',
      templateId: OFFICE_TOPO_TEMPLATE.id,
      template: linkTo(OFFICE_TOPO_TEMPLATE),
      grounding: groundingView([1, 5, 4], []),
      pinnedAt: null,
      lastRunAt: daysAgo(2, 11, 15),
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

const withMessage = (run: TaskRunView): TaskRunView => ({ ...run, runMessageId: `m-${run.id}`, conversationId: `c-${run.id}` })

export function fixtureRuns(): TaskRunView[] {
  const oib3At = daysAgo(7, 14, 40)
  return ([
    { ...runBase, id: 'r-raum-1', taskId: 't-raumliste', title: 'Raumliste V3 mit V4 abgleichen', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(0, 10, 42), finishedAt: daysAgo(0, 10, 45), grounding: snapshot([1, 2], daysAgo(0, 10, 42), []) },
    { ...runBase, id: 'r-oib-5', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4 · Fassungen vom 01.12.', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(0, 9, 40), finishedAt: daysAgo(0, 9, 48), grounding: snapshot([6, 7, 8, 9], daysAgo(0, 9, 40), [OIB2, OIB4], { runId: 'r-oib-3', runAt: oib3At }) },
    { ...runBase, id: 'r-oib-4', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(0, 9, 12), finishedAt: daysAgo(0, 9, 20), grounding: snapshot([6, 7, 8, 9], daysAgo(0, 9, 12), [OIB2, OIB4]) },
    { ...runBase, id: 'r-oib-3', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'J. Wolf', createdAt: oib3At, finishedAt: daysAgo(7, 14, 52), grounding: snapshot([6, 7, 8, 9], oib3At, [OIB2, OIB4]) },
    { ...runBase, id: 'r-oib-2', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(10, 10, 5), finishedAt: daysAgo(10, 10, 15), grounding: snapshot([6, 7, 8], daysAgo(10, 10, 5), [OIB2]) },
    { ...runBase, id: 'r-oib-1', taskId: 't-oib', title: 'Bauteil B gegen OIB-RL 2 und 4', status: 'failed', requesterName: 'T. Baumeister', createdAt: daysAgo(17, 16, 22), finishedAt: daysAgo(17, 16, 30), error: 'Der Lauf wurde abgebrochen.', grounding: snapshot([6, 7, 8], daysAgo(17, 16, 22), [OIB2]) },
    { ...runBase, id: 'r-plan-1', taskId: 't-plannummern', title: 'Plannummern und Indizes', status: 'succeeded', trigger: 'schedule', requesterName: 'T. Baumeister', createdAt: daysAgo(1, 7), finishedAt: daysAgo(1, 7, 6), grounding: snapshot([10, 6, 7], daysAgo(1, 7), []) },
    { ...runBase, id: 'r-week-1', taskId: 't-wochenbericht', title: 'Wochenbericht Projekt', status: 'succeeded', filedDocumentId: doc(10), trigger: 'schedule', requesterName: 'T. Baumeister', createdAt: daysAgo(3, 16), finishedAt: daysAgo(3, 16, 4), grounding: null },
    { ...runBase, id: 'r-chat-1', taskId: null, kind: 'deep-research', trigger: 'delegated', title: 'Stellplatznachweis Bauteil B', goal: 'Prüfe, ob die Stellplätze in der Tiefgarage von Bauteil B für die geplanten 42 Wohnungen reichen.', status: 'succeeded', requesterName: 'J. Wolf', createdAt: daysAgo(1, 15, 10), finishedAt: daysAgo(1, 15, 21), grounding: null },
    { ...runBase, id: 'r-chat-2', taskId: null, kind: 'deep-research', trigger: 'delegated', title: 'Belichtung Bauteil A', goal: 'Prüfe, ob alle Aufenthaltsräume in Bauteil A ausreichend belichtet sind.', status: 'succeeded', requesterName: 'T. Baumeister', createdAt: daysAgo(4, 9, 30), finishedAt: daysAgo(4, 9, 41), grounding: null },
    { ...runBase, id: 'r-topo-2', taskId: 't-topo', title: 'Topo-Liste abgleichen', status: 'failed', requesterName: 'M. Gerner', createdAt: daysAgo(2, 11, 15), finishedAt: daysAgo(2, 11, 17), error: 'Raumbuch_TGA.pdf konnte nicht gelesen werden: Die Datei ist passwortgeschützt.', grounding: snapshot([1, 5, 4], daysAgo(2, 11, 15), []) },
    { ...runBase, id: 'r-topo-1', taskId: 't-topo', title: 'Topo-Liste abgleichen', status: 'succeeded', requesterName: 'M. Gerner', createdAt: daysAgo(17), finishedAt: daysAgo(17, 10, 3), grounding: snapshot([1, 5, 4], daysAgo(17), []) },
  ] satisfies TaskRunView[]).map(withMessage)
}

const FINDINGS: Record<string, string[]> = {
  't-oib': [
    'Fluchtweg EG Achse C: 42 m statt höchstens 40 m (OIB-RL 2, 5.1.1)',
    'Treppenhaus TH2 OG1: Tür T30 statt EI2 30-C (OIB-RL 2, Tab. 2a)',
    'Rampe Zugang Süd: 8 % statt höchstens 6 % (OIB-RL 4, 2.1.2)',
  ],
  't-raumliste': [
    'Raum 2.14 Büro: Fläche 24,60 m² in V3, 23,90 m² in V4',
    'Raum 2.15 Besprechung: fehlt in V4',
    'Raum 3.02 Lager: Nutzung „Lager“ in V3, „Technik“ in V4',
  ],
  't-plannummern': [
    'B_GR_OG1: Planliste nennt Index C, Plankopf Index D',
    'B_SN_AA: Maßstab 1:100 in der Planliste, 1:50 im Plankopf',
  ],
  't-topo': ['Top 4: Nutzfläche 61,2 m² in der Topo-Liste, 59,8 m² in der Flächenaufstellung'],
}

const REPORTS: Record<string, string> = {
  't-oib': [
    '**3 Abweichungen** in Bauteil B gegen OIB-RL 2 und OIB-RL 4, alle anderen geprüften Punkte sind eingehalten.',
    '',
    '| Nr. | Befund | Fundstelle | Richtlinie |',
    '| --- | --- | --- | --- |',
    '| 1 | Fluchtweg EG Achse C: 42 m statt höchstens 40 m | B_GR_EG.pdf, Achse C | OIB-RL 2, 5.1.1 |',
    '| 2 | Treppenhaus TH2 OG1: Tür T30 statt EI2 30-C | B_GR_OG1.pdf, TH2 | OIB-RL 2, Tab. 2a |',
    '| 3 | Rampe Zugang Süd: 8 % statt höchstens 6 % | B_GR_EG.pdf, Raum 0.12 | OIB-RL 4, 2.1.2 |',
    '',
    'Das Brandschutzkonzept (Kap. 4.2) nennt für TH2 bereits EI2 30-C; der Grundriss OG1 ist dort noch nicht nachgezogen.',
  ].join('\n'),
  't-raumliste': [
    '**3 Abweichungen** zwischen Raumliste V3 (Einreichung) und V4 (Ausführung), 61 Räume stimmen überein.',
    '',
    '1. **Raum 2.14 Büro:** Fläche 24,60 m² in V3, 23,90 m² in V4. Fundstelle: Raumliste_Einreichung.xlsx, Zeile 31 · Raumliste_Ausführung.pdf, S. 3',
    '2. **Raum 2.15 Besprechung:** fehlt in V4. Fundstelle: Raumliste_Einreichung.xlsx, Zeile 32',
    '3. **Raum 3.02 Lager:** Nutzung „Lager“ in V3, „Technik“ in V4. Fundstelle: Raumliste_Ausführung.pdf, S. 3',
    '',
    'Die Summe der Nutzflächen sinkt dadurch von 1.482,30 m² auf 1.457,00 m².',
  ].join('\n'),
  't-plannummern': [
    '**2 Abweichungen** zwischen Planliste und Planköpfen, 1 Plan stimmt überein.',
    '',
    '- **B_GR_OG1:** Planliste nennt Index C, der Plankopf Index D. Fundstelle: Planliste_Einreichung.xlsx, Zeile 14',
    '- **B_SN_AA:** Maßstab 1:100 in der Planliste, 1:50 im Plankopf. Fundstelle: Planliste_Einreichung.xlsx, Zeile 12',
  ].join('\n'),
  't-wochenbericht': [
    '**Woche 49:** 4 neue Dateien, 2 offene Punkte, 1 Frist.',
    '',
    '- **Neu:** B_GR_EG.pdf (Index E), B_GR_OG1.pdf (Index D), Brandschutzkonzept_B.pdf (v3), Planliste_Einreichung.xlsx (Stand 3)',
    '- **Offen:** Rückmeldung der TGA zum Raumbuch (Stand 11); Tür TH2 im Grundriss OG1 nachziehen',
    '- **Frist:** Einreichunterlagen Bauteil B bis 18.12.',
  ].join('\n'),
  'r-chat-1': [
    '**Die Stellplätze reichen:** 44 Stellplätze sind geplant, 42 sind für 42 Wohnungen erforderlich.',
    '',
    '- **Erforderlich:** 1 Stellplatz je Wohnung. Fundstelle: Bauordnung Wien, Garagengesetz § 50',
    '- **Geplant:** 44 Stellplätze, davon 2 barrierefrei. Fundstelle: B_GR_EG.pdf, Raum 0.12',
  ].join('\n'),
  'r-chat-2': [
    '**Zwei Räume sind zu knapp belichtet**, alle anderen Aufenthaltsräume in Bauteil A erreichen die Lichteintrittsfläche.',
    '',
    '- **Top A.3.04, Zimmer 2:** 1,10 m² Lichteintritt statt mindestens 1,25 m². Fundstelle: OIB-RL 3, 9.1.2',
    '- **Top A.4.01, Küche:** nur über die Loggia belichtet. Fundstelle: OIB-RL 3, 9.1.3',
  ].join('\n'),
  't-topo': 'Top 4: Nutzfläche 61,2 m² in der Topo-Liste, 59,8 m² in der Flächenaufstellung. Fundstelle: Flächenaufstellung_Nutzfläche.xlsx, Zeile 7. Alle anderen Tops stimmen überein.',
}

const LOCI: Record<string, string[]> = {
  'B_GR_EG.pdf': ['Achse C', 'Raum 0.12'],
  'B_GR_OG1.pdf': ['TH2'],
  'B_SN_AA.pdf': ['Plankopf'],
  'Brandschutzkonzept_B.pdf': ['Kap. 4.2'],
  'Raumliste_Einreichung.xlsx': ['Zeile 31', 'Zeile 32'],
  'Raumliste_Ausführung.pdf': ['S. 3'],
  'Planliste_Einreichung.xlsx': ['Zeile 12', 'Zeile 14'],
}

export function fixtureRunView(run: TaskRunView): RunView {
  const at = (minutes: number) => new Date(new Date(run.createdAt).getTime() + minutes * 60_000).toISOString()
  const docs = (run.grounding?.documents ?? []).map((doc) => ({
    name: doc.name,
    ...(doc.versionLabel ? { title: `${doc.name} · ${doc.versionLabel}` } : {}),
    loci: LOCI[doc.name] ?? [],
  }))
  const guidelines = (run.grounding?.guidelines ?? []).map((guideline) => ({ name: guideline.label, loci: [] }))
  const active = run.status === 'running' || run.status === 'queued'
  const failed = run.status === 'failed' || run.status === 'error'
  const ledger: RunLedger = {
    runId: run.id,
    status: active ? 'running' : failed ? 'failed' : 'done',
    phases: active
      ? [{ phase: 'planning', startedAt: at(0) }]
      : failed
        ? [{ phase: 'planning', startedAt: at(0), endedAt: at(1) }, { phase: 'researching', startedAt: at(1) }]
        : [
            { phase: 'planning', startedAt: at(0), endedAt: at(1) },
            { phase: 'researching', startedAt: at(1), endedAt: at(4) },
            { phase: 'checking', startedAt: at(4), endedAt: at(6) },
            { phase: 'writing', startedAt: at(6), endedAt: at(7) },
          ],
    steps: active
      ? [{ id: 's1', phase: 'planning', intent: 'Grundlage lesen', startedAt: at(0), docs: [] }]
      : [
          { id: 's1', phase: 'planning', intent: 'Grundlage lesen', startedAt: at(0), docs: [...docs, ...guidelines].map((doc) => ({ ...doc, loci: [] })) },
          ...(failed
            ? []
            : [
                { id: 's2', phase: 'researching' as const, intent: 'Einträge einander zuordnen', startedAt: at(1), docs },
                {
                  id: 's3',
                  phase: 'checking' as const,
                  intent: 'Abweichungen mit Fundstelle prüfen',
                  startedAt: at(4),
                  docs,
                  findings: run.taskId ? (FINDINGS[run.taskId] ?? []) : [],
                },
              ]),
        ],
    ...(failed
      ? { error: { reason: run.error ?? 'Der Lauf wurde abgebrochen.', completedBefore: ['planning' as const] } }
      : active
        ? {}
        : { result: { reportMessageId: `m-${run.id}`, filedAt: at(7) } }),
    basis: docs,
    startedAt: at(0),
    updatedAt: at(active ? 0 : 7),
    ...(active ? {} : { finishedAt: at(7) }),
  }
  const text = run.status === 'succeeded' ? (REPORTS[run.taskId ?? run.id] ?? null) : null
  return {
    runId: run.id,
    taskId: run.taskId,
    conversationId: run.conversationId,
    messageId: run.runMessageId,
    status: run.status,
    ledger,
    report: { text, truncated: false, filedDocumentId: run.filedDocumentId },
  }
}

export function installAutomationShim(): void {
  if (typeof window === 'undefined') return
  const w = window as unknown as { __automationShim?: boolean }
  if (w.__automationShim) return
  w.__automationShim = true
  window.fetch = automationFetch(window.fetch.bind(window))
}

/** The automation backend in memory, fresh on each call: the previews install it once, a spec once per test. */
export function automationFetch(real: typeof window.fetch): typeof window.fetch {
  let tasks = fixtureTasks()
  let runs = fixtureRuns()
  let templates = [...FIXTURE_TEMPLATES]

  const json = (body: unknown, status = 200) => Response.json(body, { status })

  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url
    const url = new URL(raw, window.location.origin)
    const method = (init?.method ?? 'GET').toUpperCase()
    const path = url.pathname
    const body = typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {}

    if (path.startsWith('/api/v1/data_sources')) return json({ data_sources: [] })
    if (path === '/api/user/preferences') return method === 'GET' ? json({ prefs: {} }) : json({ ok: true })
    if (path === '/api/conversations' && method === 'GET') return json({ conversations: [] })
    if (path === '/api/skills/invocable') return json({ skills: FIXTURE_SKILLS })
    if (path === '/api/skills' && method === 'GET') return json({ skills: FIXTURE_SKILLS.map(projectSkill), categories: [] })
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
          .map((row) => ({
            id: row.id,
            filename: row.name,
            displayName: null,
            originPath: `${row.folder}/${row.name}`,
            versionCount: row.versionCount,
            revisionFacts: { revision: row.version },
            updatedAt: row.updatedAt,
          })),
      })
    }
    if (!path.startsWith(`/api/projects/${AUTOMATION_PROJECT_ID}/`)) return real(input, init)
    const rest = path.slice(`/api/projects/${AUTOMATION_PROJECT_ID}/`.length).split('/')

    const usedBy = (id: string): number => tasks.filter((task) => task.templateId === id).length
    if (rest[0] === 'task-templates' && rest[1]) {
      const template = templates.find((row) => row.id === rest[1] && row.canEdit)
      if (!template) return json({ error: 'Template not found', code: 'not_found' }, 404)
      if (method === 'DELETE') {
        templates = templates.filter((row) => row.id !== template.id)
        tasks = tasks.map((row) => (row.template?.id === template.id ? { ...row, template: null } : row))
        return new Response(null, { status: 204 })
      }
      const edited: TaskTemplateView = {
        ...template,
        ...(typeof body.name === 'string' ? { name: body.name } : {}),
        ...('description' in body ? { description: (body.description as string | null) ?? null } : {}),
        ...(typeof body.category === 'string' ? { category: body.category as TaskTemplateView['category'] } : {}),
        ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
      }
      templates = templates.map((row) => (row.id === template.id ? edited : row))
      tasks = tasks.map((row) =>
        row.template?.id === edited.id
          ? { ...row, template: linkTo(edited, row.template.follows), prompt: row.template.follows ? edited.prompt : row.prompt }
          : row,
      )
      return json({ template: { ...edited, usedBy: usedBy(edited.id) } })
    }
    if (rest[0] === 'task-templates') {
      return json({ templates: templates.map((template) => ({ ...template, usedBy: usedBy(template.id) })) })
    }
    if (rest[0] === 'runs' && rest[1]) {
      const run = runs.find((row) => row.id === rest[1])
      return run ? json(fixtureRunView(run)) : json({ error: 'Run not found', code: 'not_found' }, 404)
    }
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
      const from = templates.find((row) => row.id === body.templateId)
      const grounding = body.grounding as { documents: { documentId: string; name: string }[]; guidelines: TaskGroundingView['guidelines'] } | null
      const created: TaskView = {
        ...taskBase,
        id: `t-${Date.now()}`,
        name: String(body.name),
        prompt: String(body.prompt),
        skillName: typeof body.skillName === 'string' ? body.skillName : null,
        templateId: from?.id ?? null,
        template: from ? linkTo(from, from.prompt.trim() === String(body.prompt).trim()) : null,
        scheduleCron: (body.scheduleCron as string | null) ?? null,
        grounding: grounding
          ? { documents: grounding.documents.map((d) => ({ ...d, current: fixtureCurrentVersion(d.documentId) })), guidelines: grounding.guidelines }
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
        canEdit: true,
        usedBy: 0,
      }
      templates = [...templates, template]
      return json({ template }, 201)
    }
    if (rest[2] === 'run') {
      const from = runs.find((run) => run.id === body.fromRunId)
      const grounding: GroundingSnapshot | null =
        body.mode === 'exact' && from?.grounding
          ? { ...from.grounding, pinnedFrom: from.grounding.pinnedFrom ?? { runId: from.id, runAt: from.createdAt } }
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
        runMessageId: `m-r-${Date.now()}`,
        conversationId: `c-r-${Date.now()}`,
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
      const source = templates.find((row) => row.id === task.template?.id)
      const prompt = body.followTemplate && source ? source.prompt : String(body.prompt ?? task.prompt)
      const changed = prompt.trim() !== task.prompt.trim()
      const next = {
        ...task,
        name: String(body.name ?? task.name),
        prompt,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : task.enabled,
        template: task.template && source ? linkTo(source, body.followTemplate ? true : task.template.follows && !changed) : task.template,
      }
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
