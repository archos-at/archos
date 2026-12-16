import { OFFICE_SHELF } from '../operation'
import { mergeOperations } from '../variants'
import { binOperations } from './bins'
import { documentsOperations } from './documents'
import { foldersOperations } from './folders'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

type FileRunRouteName = (typeof documentsOperations | typeof binOperations | typeof foldersOperations)[number]['name']

const route = <const N extends FileRunRouteName>(name: N) =>
  routeNamed([...documentsOperations, ...binOperations, ...foldersOperations], name)

const onShelves = <const P extends FileRunRouteName, const O extends FileRunRouteName>(names: { project: P; office: O }) => ({
  project: route(names.project),
  office: route(names.office),
})

const START = MERGED_ROUTES['file-run-start']
const RUN_GET = MERGED_ROUTES['file-run-get']
const CHANGE = MERGED_ROUTES['file-run-change']

const A_RUN =
  'A file run is a job the server owns: it works through many documents and folders one by one, so a large batch never ' +
  'times out, and it can stop to wait for an answer.'

const SHELF_IS = `a project id from project-list, or \`${OFFICE_SHELF}\``

export const fileRunStart = mergeOperations({
  name: 'file-run-start',
  domain: 'documents',
  summary: 'Move, copy or delete several documents and folders at once, restore or empty a bin, or sort a shelf root',
  description:
    `${A_RUN} This starts one and answers at once with the run; its \`id\` is the runId that file-run-get follows ` +
    'and file-run-change acts on, under the same `kind`. `kind` says what the run does, on one shelf: `move` puts ' +
    'documents and folders into another folder; `copy` copies them into a folder of the same or another shelf; `bin` ' +
    'moves them to their shelf’s bin; `bin-entries` restores chosen entries of one bin, or empties it for good (the ' +
    'top-level `kind` stays `bin-entries`; `body.kind` says restore or purge); ' +
    `\`root-sort\` proposes a folder for every loose file in a shelf’s root and moves nothing yet (\`shelf\`: ${SHELF_IS}). What the ` +
    'caller may not touch is listed in the run’s `refused` with a reason, never skipped. A move or copy stops at name ' +
    'clashes (`conflicts`) until file-run-change answers them. A move, copy, bin or applied root sort can be undone ' +
    'with file-run-change; emptying a bin cannot.',
  discriminator: 'kind',
  variants: {
    move: route(START.move),
    copy: route(START.copy),
    bin: route(START.bin),
    'bin-entries': route(START['bin-entries']),
    'root-sort': { summary: 'Propose a folder for every loose file in a shelf root', ...onShelves(START['root-sort']) },
  },
})

export const fileRunGet = mergeOperations({
  name: 'file-run-get',
  domain: 'documents',
  summary: 'Follow a file run by its runId, see what a shelf root holds, or until when deleted files stay restorable',
  description:
    `${A_RUN} This reads one that file-run-start began: the \`kind\` it was started with and \`params.runId\`. The ` +
    'answer holds the run’s `status` and progress, what it did, what it `refused` with a reason, and for a move or ' +
    'copy the name `conflicts` that wait for file-run-change; read again until the status is final. Only the person ' +
    'who started a run reads it. `kind` `move`, `copy`, `bin`, `bin-entries` (restoring or emptying a bin: `kind` is ' +
    '`bin-entries` either way, never the run’s own restore or purge) and ' +
    '`root-sort` each read a run; a `ready` root sort holds `review`, one proposed folder per file. Two kinds need no ' +
    'runId: `shelf-root` is what a shelf’s root holds and the person’s latest root sort there, read before starting ' +
    `one (\`shelf\`: ${SHELF_IS}); \`bin-terms\` is the date until which a file deleted now stays restorable.`,
  discriminator: 'kind',
  variants: {
    move: route(RUN_GET.move),
    copy: route(RUN_GET.copy),
    bin: route(RUN_GET.bin),
    'bin-entries': route(RUN_GET['bin-entries']),
    'root-sort': route(RUN_GET['root-sort']),
    'shelf-root': {
      summary: 'What a shelf root holds and the person’s latest root sort there',
      ...onShelves(RUN_GET['shelf-root']),
    },
    'bin-terms': route(RUN_GET['bin-terms']),
  },
})

export const fileRunChange = mergeOperations({
  name: 'file-run-change',
  domain: 'documents',
  summary: 'Answer the name conflicts of a file run, apply or cancel a root sort, or undo a move, copy, delete or root sort',
  description:
    `${A_RUN} This acts on one that file-run-start began, by \`params.runId\`; \`act\` names the act and the run’s ` +
    'kind together. `resolve-move` and `resolve-copy` answer the run’s name `conflicts`, per document `replace` (it ' +
    'becomes the new version of the document holding the name), `keep_both` (under the free name the conflict ' +
    'suggests) or `skip`. `apply-root-sort` moves the files whose proposed folders the person keeps, only from a ' +
    '`ready` run; `cancel-root-sort` stops a sort before anything moved. `undo-move` moves everything back, `undo-copy` ' +
    'deletes the copies, `undo-bin` brings the deleted documents back, `undo-root-sort` sends the sorted files back to ' +
    'the root; a document that replaced another as its new version stays. Each act answers at once with the run at ' +
    'work again: follow it with file-run-get. A bin-entries run (restore or empty a bin) has no undo.',
  discriminator: 'act',
  variants: {
    'resolve-move': route(CHANGE['resolve-move']),
    'undo-move': route(CHANGE['undo-move']),
    'resolve-copy': route(CHANGE['resolve-copy']),
    'undo-copy': route(CHANGE['undo-copy']),
    'undo-bin': route(CHANGE['undo-bin']),
    'apply-root-sort': route(CHANGE['apply-root-sort']),
    'cancel-root-sort': route(CHANGE['cancel-root-sort']),
    'undo-root-sort': route(CHANGE['undo-root-sort']),
  },
})

export const fileRunMergedOperations = [fileRunStart, fileRunGet, fileRunChange] as const
