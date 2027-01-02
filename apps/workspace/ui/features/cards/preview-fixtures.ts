import { z } from 'zod'
import { answerCardSchema, validateAnswerCards, type AnswerCard } from '@/shared/cards/schemas'

type CardInput = z.input<typeof answerCardSchema>


export const PREVIEW_EXCLUDED: Record<string, 'needsModel' | 'needsDocuments' | 'noLongerWritten'> = {
  ifc_viewer: 'needsModel',
  ifc_compliance: 'needsModel',
  ifc_schedule: 'needsModel',
  ifc_element: 'needsModel',
  ifc_diff: 'needsModel',
  ifc_model_picker: 'needsModel',
  document_grid: 'needsDocuments',
  page: 'needsDocuments',
  stored_drawing: 'noLongerWritten',
}

const RAW_FIXTURES: CardInput[] = [
  {
    type: 'calculation',
    title: 'Netto-Grundfläche Brandabschnitt BA 2',
    steps: [
      {
        label: 'Netto-Grundfläche',
        operation: 'sum',
        unit: 'm²',
        operands: [
          { label: 'Büros Nord', value: 612.4, unit: 'm²', source: 'Raumbuch 3. OG' },
          { label: 'Büros Süd', value: 588, unit: 'm²', source: 'Raumbuch 3. OG' },
          {
            label: 'Gang und Nebenräume',
            value: 241.6,
            unit: 'm²',
            provenance: 'computed',
            tolerance: 2,
            source: 'Modell, Geschoß 3. OG',
          },
        ],
      },
    ],
    limit: {
      comparator: '<=',
      value: 1600,
      label: 'Büronutzung',
      reference: { document: 'OIB-Richtlinie 2', section: 'Pkt. 3.1.1', edition: 'Ausgabe Mai 2023' },
    },
  },
  {
    type: 'formula',
    title: 'Stiege Haus B',
    formula: {
      name: 'stair_step_rule',
      riser: { value: 17.5, min: 10, max: 25, step: 0.5, source: 'Einreichplan, Schnitt B-B' },
      going: { value: null, min: 20, max: 40, step: 0.5 },
    },
  },
  {
    type: 'project_profile_patch',
    title: 'Steckbrief aktualisieren: Fluchtniveau',
    rationale:
      'Sie haben angegeben, dass das oberste Fluchtniveau bei 25 m liegt — damit ist das Gebäude ein Hochhaus (> 22 m) und OIB-Richtlinie 2.3 wird anwendbar.',
    patch: [{ op: 'add', path: '/facts/escape_level_m@bldg1', value: 25 }],
    preview: [{ label: 'Fluchtniveau', before: '11–22 m', after: '> 22 m' }],
  },
  {
    type: 'memory_proposal',
    title: 'Diese Erkenntnis merken?',
    content: 'Das Büro setzt bei GK 4 durchgängig REI 90 an, auch wo REI 60 genügen würde.',
    kind: 'preference',
    confidence: 'high',
  },
  {
    type: 'document_draft',
    title: 'Aktenvermerk – Abweichung Fluchtweglänge',
    path: '/entwuerfe/aktenvermerk-fluchtweg.md',
    bytes: 4820,
    version: 3,
  },
  {
    type: 'document_draft',
    title: 'Aktenvermerk – Abweichung Fluchtweglänge',
    path: '/entwuerfe/aktenvermerk-fluchtweg.md',
    bytes: 4820,
    version: 3,
    document_id: '00000000-0000-4000-8000-000000000001',
    version_id: '00000000-0000-4000-8000-0000000000a1',
    version_state: 'draft',
  },
  {
    type: 'document_draft',
    title: 'Flächenaufstellung Top 4.xlsx',
    path: '/drafts/Flächenaufstellung Top 4.xlsx',
    bytes: 9412,
    version: 2,
    media_type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
  {
    type: 'task_created',
    task_id: '00000000-0000-4000-8000-0000000000f1',
    kind: 'submission_check',
    title: 'Einreichcheck: Bauansuchen Haus A',
    goal: 'Mach den Einreichcheck für das Bauansuchen bis Freitag',
    due_at: '2026-09-18T23:59:59.999Z',
    conversation_id: 's_00000000_0000_4000_8000_0000000000f2',
  },
  {
    type: 'file_operation_proposal',
    title: 'Drei Dateien in „Einreichung/Pläne“ verschieben',
    operation: 'move',
    operations: [
      {
        document: 'Grundriss EG.pdf',
        source: 'project',
        current: 'Nachweise',
        target_folder: 'Einreichung/Pläne',
      },
      {
        document: 'Grundriss OG.pdf',
        source: 'project',
        current: '',
        target_folder: 'Einreichung/Pläne',
      },
      {
        document: 'Schnitt A-A.pdf',
        source: 'project',
        current: 'Nachweise',
        target_folder: 'Einreichung/Pläne',
      },
    ],
    note: 'Vorschlag — es wurde noch nichts verschoben.',
  },
  {
    type: 'operation_proposal',
    title: 'Rename a folder (name: Pläne, folderId: f_1)',
    operation: 'folder-rename',
    input: { params: { id: '00000000-0000-4000-8000-0000000000a1', folderId: 'f_1' }, body: { name: 'Pläne' } },
    proposal_id: '00000000-0000-4000-8000-0000000000b1',
  },
  {
    type: 'look',
    document: { id: '00000000-0000-4000-8000-0000000000c1', name: 'Grundriss EG.pdf' },
    items: [
      { page: 2, scope: 'overview' },
      {
        page: 2,
        scope: 'region',
        region: [0.62, 0.04, 0.34, 0.22],
        where: 'oben rechts',
        question: 'Maßstab und Planstand im Plankopf?',
        reading: 'M 1:100, Stand 14.03.2026',
      },
      {
        origin: 'reference',
        page: 2,
        scope: 'region',
        region: [0.58, 0.34, 0.14, 0.22],
        where: 'in der Seitenmitte',
        label: 'Hier: Laufbreite 1,10 m',
      },
    ],
  },
  {
    type: 'revision_compare',
    older_id: '00000000-0000-4000-8000-0000000000d1',
    newer_id: '00000000-0000-4000-8000-0000000000d2',
    page: 2,
    changes: [
      { region: [0.62, 0.04, 0.34, 0.22], label: 'Plankopf: Index B statt A' },
      { region: [0.58, 0.34, 0.14, 0.22], label: 'Laufbreite 1,10 m statt 1,00 m' },
    ],
    summary: ['Plankopf: Index B statt A', 'Treppe: Laufbreite 1,10 m statt 1,00 m'],
  },
  {
    type: 'canvas_activity',
    document: { id: '00000000-0000-4000-8000-0000000000c1', name: 'Grundriss EG.pdf' },
    items: [
      {
        action: 'proposed',
        annotation_id: '00000000-0000-4000-8000-0000000000c2',
        number: 7,
        page: 1,
        shape: 'region',
        x: 0.58,
        y: 0.34,
        w: 0.14,
        h: 0.22,
        kind: 'defect',
        body: 'Laufbreite im Treppenhaus 1,10 m; für GK 4 sind 1,20 m nutzbare Laufbreite gefordert (OIB-Richtlinie 4, Pkt. 2.2).',
      },
      {
        action: 'proposed',
        annotation_id: '00000000-0000-4000-8000-0000000000c3',
        number: 8,
        page: 1,
        shape: 'point',
        x: 0.31,
        y: 0.62,
        kind: 'question',
        body: 'Ist die Tür zum Müllraum als EI2 30-C ausgeführt?',
      },
      {
        action: 'replied',
        annotation_id: '00000000-0000-4000-8000-0000000000c4',
        number: 4,
        excerpt: 'Die Brandschutztür ist im Türenbuch als EI2 30-C geführt, Position T-EG-04.',
      },
    ],
  },
  {
    type: 'surface',
    title: 'Zweiter Fluchtweg — zwei Varianten',
    components: [
      {
        id: 'root',
        component: 'Tabs',
        tabs: [
          { title: 'Außentreppe', child: 'aussen' },
          { title: 'Zweites Treppenhaus', child: 'treppenhaus' },
        ],
      },
      {
        id: 'aussen',
        component: 'Text',
        text: [
          '1. **Lage klären**: Abstand zu Fenstern und Öffnungen prüfen.',
          '2. **Brandschutzkonzept ergänzen**: Außentreppe als Fluchtweg nachweisen.',
          '3. **Einreichung** mit dem Bauansuchen.',
        ].join('\n'),
      },
      {
        id: 'treppenhaus',
        component: 'Text',
        text: [
          '1. **Grundriss anpassen**: zweites Treppenhaus im Gebäudekern.',
          '2. **Fluchtweglängen neu messen**: Längen zu beiden Treppenhäusern.',
          '3. **Einreichung** mit dem Bauansuchen.',
        ].join('\n'),
      },
    ],
  },
]

export const CARD_PREVIEW_FIXTURES: Partial<Record<AnswerCard['type'], AnswerCard>> = Object.fromEntries(
  validateAnswerCards(RAW_FIXTURES).flatMap((card) => (card ? [[card.type, card] as const] : []))
)

export function previewFixtureFor(type: string): AnswerCard | undefined {
  return CARD_PREVIEW_FIXTURES[type as AnswerCard['type']]
}
