import type { BackendOperationName } from './backend-operations'
import type { DoorOperationName } from './catalog'
import workflowAsks from './core-workflow-asks.json'

const { asks } = workflowAsks

export interface CoreWorkflowStep {
  readonly operation: DoorOperationName | BackendOperationName
  readonly value?: string
  readonly does: string
  readonly ask: string
}

interface CoreWorkflow {
  readonly name: keyof typeof asks
  readonly goal: string
  readonly asks: { readonly en: string; readonly de: string }
  readonly steps: readonly CoreWorkflowStep[]
}

const FIND_THE_PROJECT: CoreWorkflowStep = { operation: 'project-list', does: 'finds the project', ask: 'list projects' }

const FIND_ANY_DOCUMENT: CoreWorkflowStep = {
  operation: 'workspace-search',
  does: 'finds a document by name, type, drawing number or content',
  ask: 'search everything with filters',
}

export const CORE_WORKFLOWS: readonly CoreWorkflow[] = [
  {
    name: 'drawing-set-review',
    goal: 'Each sheet of a new drawing set is checked against its last revision, and what needs fixing is marked on the sheet.',
    asks: asks['drawing-set-review'],
    steps: [
      FIND_THE_PROJECT,
      { operation: 'document-list', value: 'sheets', does: 'lists the sheets of the set', ask: 'sheet index of a project' },
      {
        operation: 'document-revision-get',
        value: 'changes',
        does: 'says what changed on a sheet since its last revision',
        ask: 'what changed on a drawing since the last revision',
      },
      { operation: 'document-look', does: 'shows a page or a detail of a sheet', ask: 'look at a page of a drawing' },
      { operation: 'annotation-create', does: 'marks a finding on the sheet', ask: 'place an annotation on a document' },
    ],
  },
  {
    name: 'law-question-with-sources',
    goal: 'A building-law question is answered with the provisions it rests on, each quoted at its clause.',
    asks: asks['law-question-with-sources'],
    steps: [
      { ...FIND_THE_PROJECT, does: 'finds the project the question is about' },
      { operation: 'law-lookup', does: 'reads the provisions at the official source', ask: 'look up the building law provision' },
      { operation: 'passage-read', does: 'quotes the clause of a guideline or norm the law points to', ask: 'read the exact text of a clause' },
    ],
  },
  {
    name: 'file-find-read-documents',
    goal: 'A file is filed in the right folder of the project, found again by what it holds, and read at the pages that matter.',
    asks: asks['file-find-read-documents'],
    steps: [
      FIND_THE_PROJECT,
      { operation: 'folder-list', does: 'finds the folder to file into', ask: 'list folders of the project' },
      { operation: 'document-upload', does: 'files the document into the folder', ask: 'upload a file to a project' },
      FIND_ANY_DOCUMENT,
      { operation: 'passage-read', does: 'reads the pages that answer', ask: 'read a passage of a document' },
    ],
  },
  {
    name: 'move-a-notion-page',
    goal: 'A Notion page, fetched with Notion’s own tools, is taken over as a page here with its text, icon and fields, and what stayed behind is named.',
    asks: asks['move-a-notion-page'],
    steps: [
      { ...FIND_THE_PROJECT, does: 'finds the project it goes into' },
      { operation: 'document-upload', value: 'page', does: 'makes the page from the fetched text, sent as it came', ask: 'copy a page from Notion' },
      { operation: 'document-read', value: 'page', does: 'shows the page as it stands now', ask: 'read a wiki page' },
    ],
  },
  {
    name: 'review-round-with-meeting',
    goal: 'A drawing goes through a review round, its open items are walked in a meeting, and the decisions are kept as minutes.',
    asks: asks['review-round-with-meeting'],
    steps: [
      { ...FIND_ANY_DOCUMENT, does: 'finds the drawing' },
      { operation: 'review-change', value: 'start', does: 'opens the round with the people taking part', ask: 'start a review round on a drawing' },
      { operation: 'review-change', value: 'meeting-start', does: 'starts the meeting that walks the open items', ask: 'start a meeting' },
      {
        operation: 'review-change',
        value: 'meeting-record',
        does: 'records what the meeting decided on each item',
        ask: 'record what the meeting decided on an item',
      },
      { operation: 'review-change', value: 'meeting-change', does: 'ends the meeting', ask: 'end the meeting' },
      { operation: 'review-change', value: 'minutes-save', does: 'keeps the minutes and sends them', ask: 'keep the minutes of the meeting' },
    ],
  },
  {
    name: 'delegate-a-task',
    goal: 'A piece of work is handed to the agent as a task, and its report is read and accepted or sent back.',
    asks: asks['delegate-a-task'],
    steps: [
      FIND_THE_PROJECT,
      { operation: 'task-change', value: 'delegate', does: 'hands the work over as a task', ask: 'hand a piece of work to a task' },
      { operation: 'task-get', value: 'runs', does: 'finds the run of the task', ask: 'list the task runs of a project' },
      { operation: 'task-get', value: 'run', does: 'reads the run and its report', ask: 'read the report of a task run' },
      { operation: 'task-change', value: 'run-review', does: 'accepts the report or sends it back with a reason', ask: 'accept or reject a finished task run' },
    ],
  },
  {
    name: 'draft-and-file',
    goal: 'The agent drafts a document in the office’s own form with its own tools, and files it into the project.',
    asks: asks['draft-and-file'],
    steps: [
      FIND_THE_PROJECT,
      {
        operation: 'design-system-get',
        value: 'resolved',
        does: 'gives the office’s form for the project: fonts, colours, title block, templates',
        ask: 'the design system a project uses',
      },
      { operation: 'document-upload', does: 'files the finished document into the project', ask: 'upload a file to a project' },
    ],
  },
  {
    name: 'bim-model',
    goal: 'A question about the building model is answered with counts, areas and measured distances, each saying how it was obtained.',
    asks: asks['bim-model'],
    steps: [
      FIND_THE_PROJECT,
      { operation: 'bim-model-get', value: 'list', does: 'finds the model', ask: 'list the BIM models of a project' },
      { operation: 'bim-model-query', does: 'counts, sums and filters the model’s elements', ask: 'query a BIM model for counts and filters' },
      { operation: 'ifc-measure', does: 'measures distances, areas and clear widths', ask: 'measure distances and areas in the building model' },
    ],
  },
]
