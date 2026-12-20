import { mergeOperations } from '../variants'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'
import { skillsOperations } from './skills'
import { tasksOperations } from './tasks'

const ROUTES = [...tasksOperations, ...skillsOperations] as const

type TaskRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends TaskRouteName>(name: N) => routeNamed(ROUTES, name)

const TASK_GET = MERGED_ROUTES['task-get']
const TASK_CHANGE = MERGED_ROUTES['task-change']
const TASK_TEMPLATE_CHANGE = MERGED_ROUTES['task-template-change']
const SKILL_GET = MERGED_ROUTES['skill-get']
const SKILL_CHANGE = MERGED_ROUTES['skill-change']

export const taskGet = mergeOperations({
  name: 'task-get',
  domain: 'tasks',
  summary: 'Read a project’s tasks and task runs: the list, one task, its runs, one run with its report',
  description:
    'Tasks are standing, one-off or manual prompts the agent runs in a project (`id`, a project ' +
    'id); a run is one attempt, with a report a person accepts or rejects. `view`: `list` the tasks, newest first, ' +
    'with schedule and next run; `one` (the default) one task (`taskId` from the list): prompt, skill, data ' +
    'sources, schedule or due time, enabled; `runs` the project’s runs, newest first, filtered by task, kind, status ' +
    'or review (`review: none` waits for one); `run` one run (`runId` from `runs`) with its ledger and ' +
    'report text and the document it filed; `templates` the task templates a new task can start from. Lists page by `nextCursor`, passed as `cursor`. Act with task-change.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(TASK_GET.list),
    one: route(TASK_GET.one),
    runs: route(TASK_GET.runs),
    run: route(TASK_GET.run),
    templates: route(TASK_GET.templates),
  },
})

export const taskChange = mergeOperations({
  name: 'task-change',
  domain: 'tasks',
  summary: 'Hand work to a task, create, change, pause, delete or run a task; stop, feed, hurry or review a task run',
  description:
    'Tasks of one project (`id`, a project id; `taskId` and `runId` from task-get), by `act`. ' +
    'Any other work is `create`: a task with its own prompt and, if one fits, a skill from skill-get. Only `delete` ' +
    'and `run-cancel` destroy anything: ask the person before those, not the others. Follow a run with task-get ' +
    '`view: runs`.',
  valueText: {
    delegate:
      '`delegate` hands work over as a task that runs on its own with the asker’s rights (a check against building ' +
      'law, a completeness check of a permit submission, a document to draft or a returned draft to revise), once by ' +
      '`due` or on a `cadence`; the work is created, not done.',
    update: '`update` renames, reschedules or re-words a task (`enabled: false` pauses it).',
    delete: '`delete` deletes a task for good, its runs stay.',
    run: '`run` runs a task now.',
    'run-cancel': '`run-cancel` stops a running run.',
    'run-add-document': '`run-add-document` gives a running run one more document to read.',
    'run-write-now': '`run-write-now` makes a research run write its report now.',
    'run-review': '`run-review` accepts or rejects a finished run, a rejection’s reason going to the next run.',
    pin: '`pin` pins a task to the top of the project’s list.',
    unpin: '`unpin` takes a pinned task off the top of the list.',
  },
  discriminator: 'act',
  variants: {
    delegate: route(TASK_CHANGE.delegate),
    create: route(TASK_CHANGE.create),
    update: route(TASK_CHANGE.update),
    delete: route(TASK_CHANGE.delete),
    run: route(TASK_CHANGE.run),
    'run-cancel': route(TASK_CHANGE['run-cancel']),
    'run-add-document': route(TASK_CHANGE['run-add-document']),
    'run-write-now': route(TASK_CHANGE['run-write-now']),
    'run-review': route(TASK_CHANGE['run-review']),
    pin: route(TASK_CHANGE.pin),
    unpin: route(TASK_CHANGE.unpin),
  },
})

export const taskTemplateChange = mergeOperations({
  name: 'task-template-change',
  domain: 'tasks',
  summary: 'Save a task as an office template, change or delete one',
  description:
    'Office task templates, the ones every project of the office can start a task from (read them with task-get ' +
    '`view: templates`), by `act`: `save` makes one from a task of a project (`id`, `taskId`), keeping its prompt, ' +
    'skill, how many files it needs and cadence but none of its files; `update` changes its `name`, `description`, `category` or ' +
    '`prompt`; `delete` deletes it, the tasks made from it keep their prompt. `update` and `delete` take `templateId` ' +
    'and need its author or org:skills:manage. Only `delete` destroys anything: ask the person first.',
  discriminator: 'act',
  variants: {
    save: route(TASK_TEMPLATE_CHANGE.save),
    update: route(TASK_TEMPLATE_CHANGE.update),
    delete: route(TASK_TEMPLATE_CHANGE.delete),
  },
})

export const skillGet = mergeOperations({
  name: 'skill-get',
  domain: 'skills',
  summary: 'Find and read skills, the office’s written procedures and the platform’s ways of making PowerPoint, Word, Excel and PDF files: by task, one by name with its files, those you manage, the categories',
  description:
    'Skills are the office’s ways of working (steps, checks, deliverables) and the platform’s ways of making files: ' +
    'find the procedure before office work and follow it. A client that loads MCP skills has every one of them ' +
    'as a skill (`skill://<name>/SKILL.md`). `view`: `list` the skills you manage (platform offers, office, yours ' +
    'and, with `projectId`, the project’s) with scope, enabled, whether you may edit it and which narrower skill ' +
    'shadows it; the always-on platform skills are not switched, so not listed; `invocable` the skills a ' +
    'conversation turn may invoke, the composer’s "/" menu; `categories` the skill categories, the platform’s first. ' +
    'Ranking skills for a task and reading one skill’s full body or one of its files are values of their own. ' +
    'Write skills with skill-change.',
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(SKILL_GET.list),
    invocable: route(SKILL_GET.invocable),
    search: route(SKILL_GET.search),
    one: route(SKILL_GET.one),
    categories: route(SKILL_GET.categories),
    review: route(SKILL_GET.review),
  },
})

export const skillChange = mergeOperations({
  name: 'skill-change',
  domain: 'skills',
  summary: 'Write, change or delete a skill for yourself, the office or a project, or a skill category',
  description:
    'Skills are ways of working, never a country’s rules. `act`: `create` writes one with a lowercase hyphenated ' +
    '`name` unique in its `scope` (`user`, `organization` by default, or `project` with `projectId`), `description` ' +
    'and Markdown `body`; `update` changes its fields (`skillId` from skill-get `view: list`), ' +
    '`enabled: false` switches it off, `categoryId: null` drops its category; `delete` deletes it, tasks keep their ' +
    'copy. Categories of the office (`categoryId` from `view: categories`; a platform one is 404): ' +
    '`category-create`, `category-update`, `category-delete`. The office’s skills need org:skills:manage, a ' +
    'project’s project:skills:manage.',
  discriminator: 'act',
  variants: {
    create: route(SKILL_CHANGE.create),
    update: route(SKILL_CHANGE.update),
    delete: route(SKILL_CHANGE.delete),
    'category-create': route(SKILL_CHANGE['category-create']),
    'category-update': route(SKILL_CHANGE['category-update']),
    'category-delete': route(SKILL_CHANGE['category-delete']),
    'curated-enable': route(SKILL_CHANGE['curated-enable']),
  },
})

export const taskMergedOperations = [taskGet, taskChange, taskTemplateChange, skillGet, skillChange] as const
