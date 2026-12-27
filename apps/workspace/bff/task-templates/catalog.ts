import type { TaskTemplateView } from './wire'

export const PLAN_COMPARE_TEMPLATE: TaskTemplateView = {
  id: 'builtin:plan-compare',
  source: 'builtin',
  name: 'Planvergleich',
  description: 'Neue Pläne mit der vorigen Fassung vergleichen und die Änderungen als PDF-Bericht bekommen.',
  category: 'compare',
  skillName: null,
  prompt:
    'Vergleiche die neueste Fassung jedes Plans der Grundlage mit der vorigen Fassung. Nenne je Plan jede Änderung mit Fundstelle und was sie für die Ausführung bedeutet. Nenne auch die Pläne ohne Änderung.',
  grounding: { minDocuments: 1, guideline: 'none', guidelines: [] },
  brief: {
    output: { format: 'pdf', structure: ['Plan', 'Änderung', 'Fundstelle', 'Bedeutung'] },
    rules: [{ text: 'Nur Änderungen nennen, die im Plan zu sehen sind.', assumed: true }],
    criteria: [{ text: 'Jeder Plan der Grundlage kommt vor.', assumed: true }],
    missing: [],
    scope: 'project',
  },
  cadence: 'manual',
  scheduleCron: null,
  createdByName: null,
  createdAt: null,
  canEdit: false,
  usedBy: 0,
}

export const BUILTIN_TEMPLATES: readonly TaskTemplateView[] = [
  PLAN_COMPARE_TEMPLATE,
  {
    id: 'builtin:compare-files',
    source: 'builtin',
    name: 'Dateien abgleichen',
    description: 'Zwei Fassungen einer Liste vergleichen, z. B. Raumlisten nach Name und Fläche.',
    category: 'compare',
    skillName: 'listen-abgleich',
    prompt:
      'Gleiche mit Listen-Abgleich die Dateien der Grundlage Zeile für Zeile ab. Ordne die Einträge über Nummer und Name einander zu und vergleiche die übrigen Spalten. Melde jede Abweichung mit Fundstelle in jeder Datei.',
    grounding: { minDocuments: 2, guideline: 'optional', guidelines: [] },
    brief: null,
    cadence: 'manual',
    scheduleCron: null,
    createdByName: null,
    createdAt: null,
    canEdit: false,
    usedBy: 0,
  },
  {
    id: 'builtin:check-guideline',
    source: 'builtin',
    name: 'Gegen Richtlinie prüfen',
    description: 'Pläne oder Listen gegen eine Richtlinie oder Norm prüfen, z. B. Fluchtwege gegen eine Brandschutz-Richtlinie.',
    category: 'check',
    skillName: 'listen-abgleich',
    prompt:
      'Prüfe mit Listen-Abgleich die Dateien der Grundlage gegen die gewählte Richtlinie. Nenne jede Stelle, die der Richtlinie nicht entspricht, mit Fundstelle in der Datei und in der Richtlinie.',
    grounding: {
      minDocuments: 1,
      guideline: 'required',
      guidelines: [],
    },
    brief: null,
    cadence: 'manual',
    scheduleCron: null,
    createdByName: null,
    createdAt: null,
    canEdit: false,
    usedBy: 0,
  },
]
