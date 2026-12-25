import { mergeOperations } from '../variants'
import { baseKnowledgeOperations } from './base-knowledge'
import { crossProjectOperations } from './cross-project'
import { foldersOperations } from './folders'
import { knowledgeContextOperations } from './knowledge-context'
import { MERGED_ROUTES } from './merged-routes'
import { projectDecisionOperations } from './project-decisions'
import { projectIntakeReadingOperations } from './project-intake-reading'
import { projectsOperations } from './projects'
import { routesNamed } from './route-named'

const ROUTES = [
  ...projectsOperations,
  ...projectIntakeReadingOperations,
  ...projectDecisionOperations,
  ...crossProjectOperations,
  ...foldersOperations,
  ...knowledgeContextOperations,
  ...baseKnowledgeOperations,
] as const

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
  variants: routesNamed(ROUTES, MERGED_ROUTES['project-list']),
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
  variants: routesNamed(ROUTES, MERGED_ROUTES['project-get']),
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
  variants: routesNamed(ROUTES, MERGED_ROUTES['project-update']),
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
  variants: routesNamed(ROUTES, MERGED_ROUTES['project-check']),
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
  variants: routesNamed(ROUTES, MERGED_ROUTES['project-intake-change']),
})

export const decisionGet = mergeOperations({
  name: 'decision-get',
  domain: 'projects',
  summary: 'Read a project’s decisions: what holds, what waits to be confirmed, what is open, and its history',
  description:
    'The decision log of a project (`id`, from project-list), the place to answer what was decided, by whom, when and why. `view`: `list` ' +
    '(the default) every decision with its `standing`: `confirmed` holds, `unconfirmed` waits for one person and does not hold yet, `open` is ' +
    'a question nobody decided, `replaced` and `not_decided` are history; `one` a decision with its sources and everything done to it (`decisionId`). ' +
    'Record and change them with decision-change.',
  discriminator: 'view',
  defaultValue: 'list',
  variants: routesNamed(ROUTES, MERGED_ROUTES['decision-get']),
})

export const decisionChange = mergeOperations({
  name: 'decision-change',
  domain: 'projects',
  summary: 'Record a decision or an open question, correct, decide or replace one, or give the person’s answer to one',
  description:
    'Writes a project’s decision log (`id`, from project-list). `act`: `record` puts in what was decided or what is still open; `decide` settles an open question; ' +
    '`replaces` says which earlier decisions one takes the place of; `correct` fixes a slip or the topic; `answer` confirms, passes on or denies ' +
    'what waits for the person. What somebody has to do about it is an issue, not a decision: see issue-change.',
  discriminator: 'act',
  variants: routesNamed(ROUTES, MERGED_ROUTES['decision-change']),
})

export const projectMergedOperations = [projectList, projectGet, projectUpdate, projectCheck, projectIntakeChange, decisionGet, decisionChange] as const
