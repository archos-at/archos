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
      '/listen-abgleich Gleiche die Dateien der Grundlage Zeile für Zeile ab. Ordne die Einträge über Nummer und Name einander zu und vergleiche die übrigen Spalten. Melde jede Abweichung mit Fundstelle in jeder Datei.',
    grounding: { minDocuments: 2, guideline: 'optional', guidelines: [] },
    cadence: 'manual',
    scheduleCron: null,
    createdByName: null,
    createdAt: null,
  },
]

