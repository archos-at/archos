import { mergeOperations } from '../variants'
import { baseKnowledgeOperations } from './base-knowledge'
import { crossProjectOperations } from './cross-project'
import { foldersOperations } from './folders'
import { knowledgeContextOperations } from './knowledge-context'
import { MERGED_ROUTES } from './merged-routes'
import { projectIntakeReadingOperations } from './project-intake-reading'
import { projectsOperations } from './projects'
import { routeNamed } from './route-named'

const ROUTES = [
  ...projectsOperations,
  ...projectIntakeReadingOperations,
  ...crossProjectOperations,
  ...foldersOperations,
  ...knowledgeContextOperations,
  ...baseKnowledgeOperations,
] as const

type ProjectRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends ProjectRouteName>(name: N) => routeNamed(ROUTES, name)

const LIST = MERGED_ROUTES['project-list']
const GET = MERGED_ROUTES['project-get']
const UPDATE = MERGED_ROUTES['project-update']
const CHECK = MERGED_ROUTES['project-check']
const INTAKE = MERGED_ROUTES['project-intake-change']

const ONE_INPUT = 'describe-operation with { name, variant } shows the input of one.'

export const projectList = mergeOperations({
  name: 'project-list',
  domain: 'projects',
  summary: 'List the projects the person can see, those at an address, or the office’s other and reference projects',
  description:
    'Finds projects and their ids; most other operations take a project id from here. `list` picks which: `projects` (the ' +
    'default) is every project the person may open, one short row each (`id`, `name`, `status`, `projectName`, ' +
    '`siteAddress`, dates); `query.nameContains` finds one by either name, `query.view: "full"` adds the profile (large). ' +
    '`same-address` answers up to three projects at the address `query.label` (`lat`, `lon` sharpen it): call it before ' +
    'project-create to avoid a duplicate. `other-projects` lists the office’s other projects, closed reference projects ' +
    'above all, with status, period, federal state, rule edition and address; `body.query` finds one by name or address, and ' +
    'the project asked from is marked `current`. Its ids feed project-get `view: brief`. In a ' +
    'conversation it reaches only projects every reader may open and records what it hands out. ' +
    ONE_INPUT,
  discriminator: 'list',
  defaultValue: 'projects',
  variants: {
    projects: route(LIST.projects),
    'same-address': route(LIST['same-address']),
    'other-projects': route(LIST['other-projects']),
  },
})

export const projectGet = mergeOperations({
  name: 'project-get',
  domain: 'projects',
  summary: 'Read one project: overview, profile, record, intake, base knowledge, document findings or roles',
  description:
    'One project by id (`params.id`, from project-list), in the view the next step needs. `view` picks: `row` (the default) ' +
    'is name, status, dates and the person’s access; `overview` the project’s home page (profile summary, counts, latest ' +
    'activity), a good first read; `profile` the structured profile (facts, goals, unknowns the person marked, assumptions) ' +
    'with its `profileVersion`, read before project-update `set: profile-patch` or `profile-replace`; `record` the period ' +
    'and the people on the record, whose ids feed project-update `set: person-change` and `person-erase`; `intake` the ' +
    'setup from the documents: what the reading found in them, the suggestions waiting for a decision, reading progress ' +
    'and what is still open (decide them with project-intake-change); `intake-definition` the questionnaire with the keys ' +
    'decisions and profile patches use; `intake-needs` what a running intake reading still needs, for that reading’s ' +
    '`jobId` only; `base` the base knowledge answers about the site rest on (gate, chains, editions with their roles, ' +
    'procedures, packs, the newest confirmation, `law`; `query.asOf` reads another day), which the person confirms with ' +
    'project-update `set: base-confirm`; `findings` what the documents say about each other (a contradiction with the ' +
    'profile or between documents, a missing document or plan, pages not fully read), with their sources; `document-roles` ' +
    'which document is the Baugenehmigung, the Lageplan and so on, and the roles still missing; `brief` another project’s ' +
    'confirmed key facts and summary, by `body.projectId` from project-list `list: other-projects`. ' +
    ONE_INPUT,
  discriminator: 'view',
  defaultValue: 'row',
  variants: {
    row: route(GET.row),
    overview: route(GET.overview),
    profile: route(GET.profile),
    record: route(GET.record),
    intake: route(GET.intake),
    'intake-definition': route(GET['intake-definition']),
    'intake-needs': route(GET['intake-needs']),
    base: route(GET.base),
    findings: route(GET.findings),
    'document-roles': route(GET['document-roles']),
    brief: route(GET.brief),
  },
})

export const projectUpdate = mergeOperations({
  name: 'project-update',
  domain: 'projects',
  summary:
    'Rename, pause, close, delete or restore a project; set its start month, site or profile; add, change or erase a ' +
    'person on its record (grants no access)',
  description:
    'One change to one project per call (`params.id` from project-list); `set` says which, so each change is judged and ' +
    'confirmed on its own. `name` renames it; `status` pauses, resumes or closes it (`closed` with `outcome` and ' +
    '`endedOn`; before closing consider project-check `check: cleanup`); `start-month` sets `startedOn` (YYYY-MM, null ' +
    'clears; the end comes from closing); `site` takes an `addressId` from site-resolve, or a typed address; ' +
    '`profile-patch` changes single entries under /facts, /goals, /unknowns or /assumptions, the safe way to edit a fact; ' +
    '`profile-replace` overwrites the whole profile and needs `ifMatch`, the `profileVersion` you read; `summary` writes ' +
    'the AI profile summary again; `person-add`, `person-change` and `person-erase` keep the record’s list of people, such ' +
    'as an external planner, which grants no access: who may open the project is a project role the person sets; ' +
    '`person-erase` is the data-protection erasure and cannot be undone; `base-confirm` stores the base project-get ' +
    '`view: base` shows, on the person’s own yes; `delete` moves the project to the recently deleted list (`confirmName`, ' +
    'its exact name) and `restore` brings it back until it is purged. Read the current state with project-get first. ' +
    ONE_INPUT,
  discriminator: 'set',
  variants: {
    name: route(UPDATE.name),
    status: route(UPDATE.status),
    'start-month': route(UPDATE['start-month']),
    site: route(UPDATE.site),
    'profile-patch': route(UPDATE['profile-patch']),
    'profile-replace': route(UPDATE['profile-replace']),
    summary: route(UPDATE.summary),
    'person-add': route(UPDATE['person-add']),
    'person-change': route(UPDATE['person-change']),
    'person-erase': route(UPDATE['person-erase']),
    'base-confirm': route(UPDATE['base-confirm']),
    delete: route(UPDATE.delete),
    restore: route(UPDATE.restore),
  },
})

export const projectCheck = mergeOperations({
  name: 'project-check',
  domain: 'projects',
  summary: 'Check a project without changing it: a building’s class, contradictions in the intake answers, what to clear out',
  description:
    'An evaluation of one project (`params.id` from project-list) that writes nothing; `check` picks it. `classification` ' +
    'evaluates one building’s class under its site’s rules (the class the site’s building code defines), planned and, for a Bestand, ' +
    'today, with the open inputs and the document settling each; `body.planned`/`existing` values try a variant, and where ' +
    'the knowledge context withholds law it answers `undetermined` with its `gate`. `consistency` asks the model whether ' +
    'the intake’s free-text answers contradict the structured ones passed in the body; best effort, an `error` means ' +
    'proceed. `cleanup` proposes which documents a finished project no longer needs: a paid model ' +
    'call, so call it once, show the proposal, and bin the person’s choice with project-cleanup-confirm. ' +
    ONE_INPUT,
  discriminator: 'check',
  variants: {
    classification: route(CHECK.classification),
    consistency: route(CHECK.consistency),
    cleanup: route(CHECK.cleanup),
  },
})

export const projectIntakeChange = mergeOperations({
  name: 'project-intake-change',
  domain: 'projects',
  summary: 'Run a project’s intake: start reading the documents, decide suggestions, add or remove a building, finish',
  description:
    'The intake, where the agent reads a project’s documents (`params.id` from project-list) and the person ' +
    'decides what becomes its profile. `act` says what: `start` reads the documents now (`scope: "new"` what is unread, ' +
    '`"all"` over again; a running reading queues the next; 409 on a closed project); `decide` applies decisions on ' +
    'suggestions by key (`confirm`, `dismiss`, `answer`, `unknown`, `clear`), keys from project-get `view: intake`; ' +
    '`building` adds, renames or removes one building of a site with several (remove deletes its values and is refused ' +
    'for the last one); `complete` ends the review once nothing is left to decide, and closes a past project created to be ' +
    'closed; `reading-record` and `reading-withdraw` are a running intake reading’s own writes, up to 20 values or keys ' +
    'with that reading’s `jobId` (409 `stale-reading` once it is no longer current). Follow it with project-get ' +
    '`view: intake`. ' +
    ONE_INPUT,
  discriminator: 'act',
  variants: {
    start: route(INTAKE.start),
    decide: route(INTAKE.decide),
    building: route(INTAKE.building),
    complete: route(INTAKE.complete),
    'reading-record': route(INTAKE['reading-record']),
    'reading-withdraw': route(INTAKE['reading-withdraw']),
  },
})

export const projectMergedOperations = [projectList, projectGet, projectUpdate, projectCheck, projectIntakeChange] as const
