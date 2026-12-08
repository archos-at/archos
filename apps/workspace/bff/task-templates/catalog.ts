import type { TaskTemplateView } from './wire'

export const ARCHOS_TEMPLATES: readonly TaskTemplateView[] = [
  {
    id: 'archos:compare-files',
    source: 'archos',
    name: 'Dateien abgleichen',
    description: 'Zwei Fassungen einer Liste vergleichen, z. B. Raumlisten nach Name und Fläche.',
    category: 'compare',
    skillName: 'listen-abgleich',
    prompt:
      'Gleiche mit Listen-Abgleich die Dateien der Grundlage Zeile für Zeile ab. Ordne die Einträge über Nummer und Name einander zu und vergleiche die übrigen Spalten. Melde jede Abweichung mit Fundstelle in jeder Datei.',
    grounding: { minDocuments: 2, guideline: 'optional', guidelines: [] },
    cadence: 'manual',
    scheduleCron: null,
    createdByName: null,
    createdAt: null,
  },
  {
    id: 'archos:check-guideline',
    source: 'archos',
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
    cadence: 'manual',
    scheduleCron: null,
    createdByName: null,
    createdAt: null,
  },
]
