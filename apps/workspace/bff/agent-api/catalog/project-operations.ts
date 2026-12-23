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
const PROJECT_GET = MERGED_ROUTES['project-get']
const UPDATE = MERGED_ROUTES['project-update']
const CHECK = MERGED_ROUTES['project-check']
const INTAKE = MERGED_ROUTES['project-intake-change']

export const projectList = mergeOperations({
  name: 'project-list',
  domain: 'projects',
  summary: 'List the projects the person can see, or those at an address',
  description:
    'Finds projects and their ids; most other operations take a project id from here. `list` picks which: `projects` (the ' +
    'default) is every project the person may open, one short row each (`id`, `name`, `status`, `projectName`, ' +
    '`siteAddress`, dates); `nameContains` finds one by either name (when none holds it, `similar` lists the nearest names), `view: "full"` adds the profile (large). ' +
    '`same-address` answers up to three projects at the address `label` (`lat`, `lon` sharpen it): call it before ' +
    'project-create to avoid a duplicate.',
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
    'One project by id (`projectId`, from project-list), in the view the next step needs. `view` picks: `row` (the default) ' +
    'is name, status, dates and the person’s access; `overview` the project’s home page (profile summary, counts, latest ' +
    'activity), a good first read, with `include: ["members"]` also who is on the project and their roles; `profile` ' +
    'the structured profile (facts, goals, unknowns the person marked, assumptions) with its `profileVersion`, read before ' +
    'project-update `set: profile-patch` or project-profile-replace; `record` the period and the people on the record, whose ids feed project-update `set: person-change` and `person-erase`; `intake` the ' +
    'setup from the documents: what the reading found in them, the suggestions waiting for a decision, reading progress ' +
    'and what is still open (decide them with project-intake-change); `intake-definition` the questionnaire with the keys ' +
    'decisions and profile patches use; `base` the base knowledge answers about the site rest on (gate, chains, editions with their roles, ' +
    'procedures, packs, the newest confirmation, `law`; `asOf` reads another day), which only the person ' +
    'confirms; `findings` what the documents say about each other (a contradiction with the ' +
    'profile or between documents, a missing document or plan, pages not fully read), with their sources; `document-roles` ' +
    'which document is the Baugenehmigung, the Lageplan and so on, and the roles still missing.',
  discriminator: 'view',
  defaultValue: 'row',
  variants: {
    row: route(PROJECT_GET.row),
    overview: route(PROJECT_GET.overview),
    profile: route(PROJECT_GET.profile),
    record: route(PROJECT_GET.record),
    intake: route(PROJECT_GET.intake),
    'intake-definition': route(PROJECT_GET['intake-definition']),
    'intake-needs': route(PROJECT_GET['intake-needs']),
    base: route(PROJECT_GET.base),
    findings: route(PROJECT_GET.findings),
    'document-roles': route(PROJECT_GET['document-roles']),
    brief: route(PROJECT_GET.brief),
  },
})

export const projectUpdate = mergeOperations({
  name: 'project-update',
  domain: 'projects',
  summary:
    'Rename, pause, close, delete or restore a project; set its start month, site or profile; add, change or erase a ' +
    'person on its record (grants no access)',
  description:
    'One change to one project per call (`projectId` from project-list); `set` says which, so each change is judged and ' +
    'confirmed on its own. `name` renames it; `status` pauses, resumes or closes it (`closed` with `outcome` and ' +
    '`endedOn`; before closing consider project-check `check: cleanup`); `start-month` sets `startedOn` (YYYY-MM, null ' +
    'clears; the end comes from closing); `site` takes an `addressId` from knowledge-get `view: site`, or a typed address; ' +
    '`profile-patch` changes single entries under /facts, /goals, /unknowns or /assumptions, the safe way to edit a fact ' +
    '(project-profile-replace overwrites the whole profile, with `ifMatch` the `profileVersion` you read); `summary` writes ' +
    'the AI profile summary again; `person-add`, `person-change` and `person-erase` keep the record’s list of people, such ' +
    'as an external planner, which grants no access: who may open the project is a project role the person sets; ' +
    '`person-erase` is the data-protection erasure and cannot be undone; `delete` moves the project to the recently deleted list (`confirmName`, ' +
    'its exact name) and `restore` brings it back until it is purged. Read the current state with project-get first.',
  discriminator: 'set',
  variants: {
    name: route(UPDATE.name),
    status: route(UPDATE.status),
    'start-month': route(UPDATE['start-month']),
    site: route(UPDATE.site),
    'profile-patch': route(UPDATE['profile-patch']),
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
    'An evaluation of one project (`projectId` from project-list) that writes nothing; `check` picks it. `classification` ' +
    'evaluates one building’s class under its site’s rules (the class the site’s building code defines), planned and, for a Bestand, ' +
    'today, with the open inputs and the document settling each; `planned`/`existing` values try a variant, and where ' +
    'the knowledge context withholds law it answers `undetermined` with its `gate`. `consistency` asks the model whether ' +
    'the intake’s free-text answers contradict the structured ones passed in the body; best effort, an `error` means ' +
    'proceed. `cleanup` proposes which documents a finished project no longer needs: a paid model ' +
    'call, so call it once, show the proposal, and bin the person’s choice with document-update `act: cleanup`.',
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
    'The intake, where the agent reads a project’s documents (`projectId` from project-list) and the person ' +
    'decides what becomes its profile. `act` says what: `start` reads the documents now (`scope: "new"` what is unread, ' +
    '`"all"` over again; a running reading queues the next; 409 on a closed project); `decide` applies decisions on ' +
    'suggestions by key (`confirm`, `dismiss`, `answer`, `unknown`, `clear`), keys from project-get `view: intake`; ' +
    '`building` adds, renames or removes one building of a site with several (remove deletes its values and is refused ' +
    'for the last one); `complete` ends the setup so work can start, with open points left open and nothing confirmed, and closes a past project created to be ' +
    'closed. Follow it with project-get `view: intake`.',
  discriminator: 'act',
  variants: {
    start: route(INTAKE.start),
    decide: route(INTAKE.decide),
    building: route(INTAKE.building),
    complete: route(INTAKE.complete),
    'reading-record': route(INTAKE['reading-record']),
    'reading-withdraw': route(INTAKE['reading-withdraw']),
    'reading-propose': route(INTAKE['reading-propose']),
  },
})

export const projectMergedOperations = [projectList, projectGet, projectUpdate, projectCheck, projectIntakeChange] as const
