import { mergeOperations } from '../variants'
import { baseKnowledgeOperations } from './base-knowledge'
import { baseKnowledgeTimeOperations } from './base-knowledge-time'
import { conversationsOperations } from './conversations'
import { foldersOperations } from './folders'
import { knowledgeOperations } from './knowledge'
import { knowledgeContextOperations } from './knowledge-context'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

const ROUTES = [
  ...knowledgeOperations,
  ...baseKnowledgeOperations,
  ...baseKnowledgeTimeOperations,
  ...knowledgeContextOperations,
  ...conversationsOperations,
  ...foldersOperations,
] as const

type KnowledgeRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends KnowledgeRouteName>(name: N) => routeNamed(ROUTES, name)

const KNOWLEDGE_GET = MERGED_ROUTES['knowledge-get']
const BASE_KNOWLEDGE_GET = MERGED_ROUTES['base-knowledge-get']
const BASE_KNOWLEDGE_CHANGE = MERGED_ROUTES['base-knowledge-change']
const BASE_KNOWLEDGE_DECIDE = MERGED_ROUTES['base-knowledge-decide']
const NORM_SORT = MERGED_ROUTES['norm-sort']

export const knowledgeGet = mergeOperations({
  name: 'knowledge-get',
  domain: 'knowledge',
  summary: 'Read what the knowledge holds: the building-law corpus and its PDFs, coverage per country, the norm register, the works and which edition applied on a date, the citation style, a site address',
  description:
    'Facts about the knowledge answers rest on, without searching it: search passages with knowledge-search, read a ' +
    'law with law-lookup. `view`: `corpus` the documents of the building-law corpus released in the office’s ' +
    'countries, and whether each is indexed; `corpus-document` one of them as a PDF up to 5 MiB (`params.fileName` ' +
    'exactly as `corpus` lists it), to quote a source a citation points at; `coverage` how far the base knowledge ' +
    'goes in each country the office is entitled to (none, open, core, full); `norm-register` the laws and authority ' +
    'guidance known by number, narrowed by `federalState` or `topic`, whose `documentNumber` is law-lookup’s ' +
    '`instrument`; `works` the works the office reads with their ids, narrowed by `territoryId` or `q`; ' +
    '`edition-as-of` which edition of one work (`workId` from `works`) applied on `asOf`, or to a permit procedure ' +
    '(`projectId` from project-list, `procedureId`): exactly one way; `citation-style` how the office’s home country writes a ' +
    'reference, per language; `site` looks a typed address (`q`) up in the official registers and answers a ' +
    'verified site with its municipality and competent authority, or candidates to ask the person about; its ' +
    '`addressId` goes to project-update `set: site`.',
  discriminator: 'view',
  variants: {
    corpus: route(KNOWLEDGE_GET.corpus),
    'corpus-document': route(KNOWLEDGE_GET['corpus-document']),
    coverage: route(KNOWLEDGE_GET.coverage),
    'norm-register': route(KNOWLEDGE_GET['norm-register']),
    'edition-as-of': route(KNOWLEDGE_GET['edition-as-of']),
    works: route(KNOWLEDGE_GET.works),
    'citation-style': route(KNOWLEDGE_GET['citation-style']),
    'citation-format': route(KNOWLEDGE_GET['citation-format']),
    site: route(KNOWLEDGE_GET.site),
    address: route(KNOWLEDGE_GET.address),
  },
})

export const baseKnowledgeGet = mergeOperations({
  name: 'base-knowledge-get',
  domain: 'knowledge',
  summary: 'Read the office’s base knowledge (its standards, commentaries and directives): the entries, one entry, the folders, norms waiting in a project or office shelf folder',
  description:
    'The base knowledge is office shelf documents read as norms; only confirmed entries reach answers, and any ' +
    'member may read them. `view`: `list` the entries, those needing a person first, narrowed by `folderId` (with ' +
    'its subfolders), `attention`, `kind` or `q`; `one` (the default) one entry (`params.entryId` from `list`) with ' +
    'its `values`, `status` (proposed until confirmed), `textUse`, `freshness` and `binding`; `folders` the ' +
    'base-knowledge root folder (`rootId`) and every folder below it, which are office shelf folders; ' +
    '`project-norms` the files of a project (`params.id`, a project id) that read as norms the office shelf lacks, ' +
    'and the references norms moved out left behind; `folder-norms` the files of an office shelf folder ' +
    '(`params.folderId` from folder-list `shelf: office_shelf`) that read as norms and wait for a decision. Keep ' +
    'entries up with base-knowledge-change; bring norms in with norm-sort.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(BASE_KNOWLEDGE_GET.list),
    one: route(BASE_KNOWLEDGE_GET.one),
    folders: route(BASE_KNOWLEDGE_GET.folders),
    'project-norms': route(BASE_KNOWLEDGE_GET['project-norms']),
    'folder-norms': route(BASE_KNOWLEDGE_GET['folder-norms']),
  },
})

export const baseKnowledgeChange = mergeOperations({
  name: 'base-knowledge-change',
  domain: 'knowledge',
  summary: 'Propose, change, check, unlist or remove base-knowledge entries, many at once, or create a base-knowledge folder',
  description:
    'Upkeep of the office’s base knowledge; every act needs org:office_shelf:manage. `act`: `propose` records an ' +
    'office shelf document (`documentId` from document-list) as a standard, commentary, directive, guideline or law ' +
    'from its masthead values, used by no answer until a person confirms it. On one entry (`params.entryId` from ' +
    'base-knowledge-get `view: list`): `update` changes a confirmed entry’s descriptive values, keeping the earlier ' +
    'ones in its history; `check` records that somebody checked the copy is still the edition in force, and the ' +
    'result; `unlist` takes it off the base knowledge and keeps the file on the office shelf; `remove` deletes it ' +
    'with its document, history and checks for good. `bulk` checks, moves or removes up to 50 entries at once, one ' +
    'result each; `folder-create` makes a folder under the base-knowledge root or one of its folders. Confirming an ' +
    'entry, its licence and reports of wrong law are base-knowledge-decide; a new file or edition is uploaded with ' +
    'document-upload `as: base-knowledge` or `as: edition`.',
  discriminator: 'act',
  variants: {
    propose: route(BASE_KNOWLEDGE_CHANGE.propose),
    update: route(BASE_KNOWLEDGE_CHANGE.update),
    check: route(BASE_KNOWLEDGE_CHANGE.check),
    unlist: route(BASE_KNOWLEDGE_CHANGE.unlist),
    remove: route(BASE_KNOWLEDGE_CHANGE.remove),
    bulk: route(BASE_KNOWLEDGE_CHANGE.bulk),
    'folder-create': route(BASE_KNOWLEDGE_CHANGE['folder-create']),
  },
})

export const baseKnowledgeDecide = mergeOperations({
  name: 'base-knowledge-decide',
  domain: 'knowledge',
  summary: 'The person’s own statements on base knowledge: confirm a proposed entry, its licence, or report wrong law to the platform',
  description:
    'Statements only the person makes, each on their own yes; ask before every call. Each `act` says in its own ' +
    'description what it states. An entry’s `params.entryId` comes from base-knowledge-get `view: list`. `report` ' +
    'opens a draft change request for a platform reviewer when the base knowledge of a country the office is ' +
    'entitled to holds wrong law: the work or edition, the answer that showed it, and what is wrong in one sentence. ' +
    'It changes nothing an answer reads.',
  discriminator: 'act',
  variants: {
    confirm: route(BASE_KNOWLEDGE_DECIDE.confirm),
    licence: route(BASE_KNOWLEDGE_DECIDE.licence),
    report: route(BASE_KNOWLEDGE_DECIDE.report),
  },
})

export const normSort = mergeOperations({
  name: 'norm-sort',
  domain: 'knowledge',
  summary: 'Sort norms into the base knowledge: recognise which office shelf files are norms, settle the proposals, move a project’s norms to the office shelf, decide an office shelf folder’s norms',
  description:
    'Turns files that read as norms into base knowledge; every act needs org:office_shelf:manage. `act`: ' +
    '`recognize` reads the names of up to 50 office shelf documents (`documentIds` from document-list) and proposes ' +
    'each norm as an entry, a new edition of a confirmed work, or a duplicate, its text withheld until settled; ' +
    '`place-project` moves the norms of a project (`params.id`, a project id; files from base-knowledge-get ' +
    '`view: project-norms`) to the office shelf, each as an entry or edition leaving a reference, suggests them to ' +
    'the managers, or keeps them in the project. Settling recognised proposals and deciding an office shelf ' +
    'folder’s norms are the person’s decisions, values of their own.',
  discriminator: 'act',
  variants: {
    recognize: route(NORM_SORT.recognize),
    settle: route(NORM_SORT.settle),
    'place-project': route(NORM_SORT['place-project']),
    'decide-folder': route(NORM_SORT['decide-folder']),
  },
})

export const knowledgeMergedOperations = [knowledgeGet, baseKnowledgeGet, baseKnowledgeChange, baseKnowledgeDecide, normSort] as const
