import { z } from 'zod'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { disconnectQuerySchema, invitationParams, keepRequestSchema, linkFolderRequestSchema, linkRequestSchema, officeSearchSchema, saveRequestSchema, serverPathSchema } from '@/lib/file-server/wire'
import { continueKeepRunSchema, keepPlanQuery, keepRunQuery, startKeepRunSchema } from '@/lib/file-server/keep-runs/types'
import type { AgentOperation } from '../operation'

const projectParams = z.object({ id: z.guid().describe('The project id (a UUID), from project-list.') })
const serverParams = z.object({ serverId: z.guid().describe('The file server’s id (a UUID), from organization-get `view: file-servers`.') })

const invitationIdParams = invitationParams.extend({ invitationId: invitationParams.shape.invitationId.describe('The link’s id, from `invitations` of organization-get `view: file-servers`.') })

const keepRunParams = projectParams.extend({ runId: z.guid().describe('The run’s `id`, as file-run-start `kind: server` answered it.') })

const listFirst = (files: string): string =>
  `that would be ${files} files at once, and only the person says what their project holds. Show them the list first, grouped, each file with its reason, and what is missing, broken or doubtful. After their yes, send this again with "confirmed": true.`

const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const SERVER = '6f1c2a9e-3b4d-4e5f-8a7b-9c0d1e2f3a4b'
const DOCUMENT = '8a1f0c2d-6b3e-4f57-9c80-1d2e3f4a5b6c'
const SECTION = '/server/2024_017 Lindengasse/Statics/S-101_D.pdf'

export const fileServerOperations = [
  {
    name: 'server-files-keep',
    domain: 'documents',
    summary: 'Copy files of the office’s server into the project',
    description:
      'Copies files of the office’s own server into the project, by the `/server/…` paths files-browse printed. Without `folderId` each goes into the folder of the project that matches its folder on the server, made when missing; `filedIn` says which. ' +
      'A file of the same name that lies elsewhere now becomes the next version of `documentId` (one path); a new index under another name is copied without it. ' +
      'Only when the person wants the file in the project; an answer needs no copy. More than ten: first show the person the list, each file with its reason, and send `confirmed: true` after their yes. ' +
      'Offers, price lists, contracts, fees, wages and personnel files only when they ask for that very file. The server keeps its files as they are. Answers per file `status`: `kept`, ' +
      '`already_there` (unchanged since it was copied), `new_version` (it changed on the server, or it follows the document you named), `name_taken` (only with `sameName: ask`) or `failed` with a `reason`; one failure ' +
      'never fails the others. Each has its `documentId`; follow the reading with document-get `view: status`. Needs project:documents:write.',
    method: 'POST',
    path: '/api/projects/[id]/server-files/keep',
    params: projectParams,
    body: keepRequestSchema.extend({ confirmed: z.literal(true).optional().describe('The person has seen the list of these files and said yes. Only for more than ten.') }),
    needsYes: async (session, { params, body }) => {
      const { paths, confirmed } = body as { paths: string[]; confirmed?: true }
      if (confirmed) return null
      const { manyInOneGo } = await import('@/lib/file-server/service')
      const files = await manyInOneGo(session, String(params?.id), paths)
      return files === null
        ? null
        : listFirst(String(files))
    },
    links: 'document',
    feature: FEATURE_FLAGS.fileServer,
    examples: [{ params: { id: PROJECT }, body: { paths: [SECTION] } }],
    load: () => import('@/app/api/projects/[id]/server-files/keep/route'),
  },
  {
    name: 'server-files-keep-run-start',
    domain: 'documents',
    summary: 'Copy a whole folder, or many files, of the office’s server into the project',
    description:
      'Copies `paths` (up to 5000 `/server/…` files), or every file of one `folder` and the folders in it that the project does not have as it is now. The ' +
      'server’s side works through them, also when nobody waits. Look at file-run-get `kind: server-plan` first and tell the person how many files and how much that is. ' +
      'More than ten, or a folder: only after their yes, with `confirmed: true`. Offers, price lists, contracts, fees, wages and personnel files only when they ask for those very files. ' +
      'Without `folderId` each goes where its folder on the server matches. Answers at once with the run; follow it with file-run-get `kind: server`. Needs project:documents:write.',
    method: 'POST',
    path: '/api/projects/[id]/server-files/keep-runs',
    params: projectParams,
    body: startKeepRunSchema.safeExtend({ confirmed: z.literal(true).optional().describe('The person knows which files these are and how many, and said yes. For a folder and for more than ten files.') }),
    needsYes: async (session, { params, body }) => {
      const { paths, folder, confirmed } = body as { paths?: string[]; folder?: string; confirmed?: true }
      if (confirmed) return null
      if (folder) return listFirst(`all the files of “${folder}”, as many as file-run-get \`kind: server-plan\` counts,`)
      const { manyInOneGo } = await import('@/lib/file-server/service')
      const files = await manyInOneGo(session, String(params?.id), paths ?? [])
      return files === null ? null : listFirst(String(files))
    },
    links: 'document',
    feature: FEATURE_FLAGS.fileServer,
    examples: [{ params: { id: PROJECT }, body: { folder: '/server/2024_017 Lindengasse/Statics', confirmed: true } }],
    load: () => import('@/app/api/projects/[id]/server-files/keep-runs/route'),
  },
  {
    name: 'server-files-keep-run-get',
    domain: 'documents',
    summary: 'Follow a copy of many server files into a project',
    description:
      'The run’s `status` (`copying`, `copied`, `stopped`, `failed`), how many of `total` are `done`, `counts` per outcome, and `files` with what became of each, from ' +
      '`after` on. `problem` says why it stopped, or while `copying` that it waits for the server. `left` files can be tried with file-run-change `act: continue-server`. Only its starter reads it.',
    method: 'GET',
    path: '/api/projects/[id]/server-files/keep-runs/[runId]',
    params: keepRunParams,
    query: keepRunQuery,
    feature: FEATURE_FLAGS.fileServer,
    ownProjectOnly: true,
    load: () => import('@/app/api/projects/[id]/server-files/keep-runs/[runId]/route'),
  },
  {
    name: 'server-files-keep-runs-get',
    domain: 'documents',
    summary: 'List the person’s copies of many server files in a project',
    description: 'The latest five that run or ended and were not put away, the newest first, each as file-run-get `kind: server` answers it but without its files.',
    method: 'GET',
    path: '/api/projects/[id]/server-files/keep-runs',
    params: projectParams,
    feature: FEATURE_FLAGS.fileServer,
    ownProjectOnly: true,
    load: () => import('@/app/api/projects/[id]/server-files/keep-runs/route'),
  },
  {
    name: 'server-files-keep-plan',
    domain: 'documents',
    summary: 'Say how many files copying a whole server folder would bring into the project',
    description:
      'Counts the `files` in `folder` and below that the project does not have as they are now, their `bytes`, and those `alreadyThere`. Copies nothing. `complete: false`: ' +
      'there are more than were counted. One copy takes at most `most`.',
    method: 'GET',
    path: '/api/projects/[id]/server-files/keep-plan',
    params: projectParams,
    query: keepPlanQuery,
    feature: FEATURE_FLAGS.fileServer,
    ownProjectOnly: true,
    examples: [{ params: { id: PROJECT }, query: { folder: '/server/2024_017 Lindengasse/Statics' } }],
    load: () => import('@/app/api/projects/[id]/server-files/keep-plan/route'),
  },
  {
    name: 'server-files-keep-run-continue',
    domain: 'documents',
    summary: 'Go on with a copy of many server files that stopped, or settle its taken names',
    description:
      'Without `choices` it tries the files that were not reached or failed on the way. With `choices` it settles files that are `name_taken`: `replace` makes the file the next ' +
      'version of the document of that name, `keep_both` files it under a free name, `skip` leaves it out. Answers at once with the run; follow it with file-run-get `kind: server`.',
    method: 'POST',
    path: '/api/projects/[id]/server-files/keep-runs/[runId]/continue',
    params: keepRunParams,
    body: continueKeepRunSchema,
    feature: FEATURE_FLAGS.fileServer,
    load: () => import('@/app/api/projects/[id]/server-files/keep-runs/[runId]/continue/route'),
  },
  {
    name: 'server-files-keep-run-stop',
    domain: 'documents',
    summary: 'Stop a copy of many server files',
    description: 'Copies nothing more. What was copied stays; document-update `act: bin` or file-run-start `kind: bin` takes it out. `act: continue-server` goes on. No body.',
    method: 'POST',
    path: '/api/projects/[id]/server-files/keep-runs/[runId]/stop',
    params: keepRunParams,
    feature: FEATURE_FLAGS.fileServer,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/server-files/keep-runs/[runId]/stop/route'),
  },
  {
    name: 'server-file-save',
    domain: 'documents',
    summary: 'Save a document of the project as a new file on the office’s server',
    description:
      'Puts a copy of one document of the project into a linked folder of the office’s own server: `path` is that folder under `/server/`, `name` ' +
      'another file name. Only a new file: nothing on the server is replaced, a name that is taken is refused. It works only where the office ' +
      'allowed new files when it set the server up (`saves` in folder-list `view: server-linked`). A person says yes to each. Nothing here ' +
      'takes the file away again. Needs project:documents:write.',
    method: 'POST',
    path: '/api/projects/[id]/server-files/save',
    params: projectParams,
    body: saveRequestSchema,
    feature: FEATURE_FLAGS.fileServer,
    personDecides: true,
    examples: [{ params: { id: PROJECT }, body: { documentId: DOCUMENT, path: '/server/2024_017 Lindengasse/Statics' } }],
    load: () => import('@/app/api/projects/[id]/server-files/save/route'),
  },
  {
    name: 'server-file-get',
    domain: 'documents',
    summary: 'Read one file of the office’s server, the file itself',
    description:
      'The bytes of one file in a folder of the office’s server that is linked to the project, by its `/server/…` `path`, as an attached ' +
      'resource (base64 `blob`) up to 5 MiB; a script-run script gets it under /workspace. It is kept nowhere. What it says: files-browse `how: read`.',
    method: 'GET',
    path: '/api/projects/[id]/server-files/content',
    params: projectParams,
    query: z.object({ path: serverPathSchema.describe('The file’s path under `/server/`, as files-browse printed it.') }),
    feature: FEATURE_FLAGS.fileServer,
    ownProjectOnly: true,
    binaryResponse: ['application/octet-stream', 'application/pdf', 'image/*'],
    examples: [{ params: { id: PROJECT }, query: { path: SECTION } }],
    load: () => import('@/app/api/projects/[id]/server-files/content/route'),
  },
  {
    name: 'server-files-search',
    domain: 'documents',
    summary: 'Find files on the office’s server by name, over every project',
    description:
      'Files on the office’s own server whose name, together with that of their project, holds every word of `text`, over all projects the person may open, or `projectIds`: the newest first, each with its project ' +
      'and the `/server/…` path files-browse and document-get `view: server-file` take there. `unsearched` names the projects whose server did not answer: say so. ' +
      'Only folders linked to a project are there. What stands inside files: files-browse `how: grep`, one project at a time.',
    method: 'POST',
    path: '/api/search/office-server',
    body: officeSearchSchema,
    readOnly: true,
    spansProjects: 'always',
    feature: FEATURE_FLAGS.fileServer,
    examples: [{ body: { text: 'Brandschutz' } }],
    load: () => import('@/app/api/search/office-server/route'),
  },
  {
    name: 'server-folders-get',
    domain: 'folders',
    summary: 'List the folders of the office’s server that are linked to a project',
    description:
      'Every folder of the office’s own file server a project can look into: its `path` for files-browse, where it lies on which server, ' +
      'whether that server is reachable now and, if not, since when. Everybody who may open the project sees them.',
    method: 'GET',
    path: '/api/projects/[id]/server-folders',
    params: projectParams,
    feature: FEATURE_FLAGS.fileServer,
    ownProjectOnly: true,
    load: () => import('@/app/api/projects/[id]/server-folders/route'),
  },
  {
    name: 'server-folder-choices',
    domain: 'folders',
    summary: 'List the folders of a file server that can be linked to a project',
    description:
      'What an administrator of the office can link: the shared folders of one server or, with `path`, the folders inside one, each with its ' +
      'number of files, the projects it is linked to and those it probably belongs to (`likely`, 0 to 1). `holds`: a folder of many projects with so many folders in it; link the ones in it, not it. `files` names what lies directly in `path`. Link one with folder-change `act: server-link`.',
    method: 'GET',
    path: '/api/organization/file-servers/[serverId]/folders',
    params: serverParams,
    query: z.object({ path: z.string().max(4000).optional().describe('A `folder` of an earlier answer, to see the folders in it.') }),
    spansProjects: 'always',
    feature: FEATURE_FLAGS.fileServer,
    load: () => import('@/app/api/organization/file-servers/[serverId]/folders/route'),
  },
  {
    name: 'server-copies-get',
    domain: 'folders',
    summary: 'List what was copied from a file server into the office’s projects',
    description:
      'Every document of a project that somebody copied from this server: its `path` there, the project, who copied it and when, the newest first. ' +
      'All other files stay on the server alone. Only documents the person finds in their project themselves are named: say so. Once the server is disconnected, a copy that `stays` was worked on since or is not theirs to delete; the others can go to the bin with file-run-start `kind: bin`, one run per project, after the person has seen how many in which projects and said yes. Needs an administrator of the office.',
    method: 'GET',
    path: '/api/organization/file-servers/[serverId]/copies',
    params: serverParams,
    spansProjects: 'always',
    links: 'document',
    feature: FEATURE_FLAGS.fileServer,
    load: () => import('@/app/api/organization/file-servers/[serverId]/copies/route'),
  },
  {
    name: 'server-folder-link',
    domain: 'folders',
    summary: 'Link a folder of the office’s server to a project',
    description:
      'Everybody who may open the project, and the agent for them, can then look into this folder of the office’s server and all below it. ' +
      '`folder` comes from folder-list `view: server-choices`. A project can have several. A folder that is renamed or moved on the server is followed by itself; one shown with the problem `missing` was not found, and `replaces` names it when this folder is the same one. A folder that holds many projects is refused with `holds_projects`: tell the person what it would open and to whom. Only an administrator of the office links. Answers the project’s folders.',
    method: 'PUT',
    path: '/api/projects/[id]/server-folders',
    params: projectParams,
    body: linkFolderRequestSchema,
    feature: FEATURE_FLAGS.fileServer,
    sensitivity: 'access',
    examples: [{ params: { id: PROJECT }, body: { serverId: SERVER, folder: 'Projekte/2024_017 Lindengasse' } }],
    load: () => import('@/app/api/projects/[id]/server-folders/route'),
  },
  {
    name: 'server-folder-request',
    domain: 'folders',
    summary: 'Ask the office’s administrators to link this project’s folder on the server',
    description:
      'For somebody who may not link: the administrators who may open the project are told in their inbox that its folder on the office’s server is missing, ' +
      'and whoever asked is told once it is there. Links nothing itself. Refused with `nobody_to_ask` when no administrator may open the project. No body.',
    method: 'POST',
    path: '/api/projects/[id]/server-folders/request',
    params: projectParams,
    feature: FEATURE_FLAGS.fileServer,
    idempotent: true,
    load: () => import('@/app/api/projects/[id]/server-folders/request/route'),
  },
  {
    name: 'server-folder-unlink',
    domain: 'folders',
    summary: 'Unlink a folder of the office’s server from a project',
    description:
      'The project no longer looks into this folder. Nothing on the server changes, and copies in the project stay. ' +
      '`serverId` and `folder` come from folder-list `view: server-linked`. Only an administrator of the office unlinks.',
    method: 'DELETE',
    path: '/api/projects/[id]/server-folders',
    params: projectParams,
    body: linkRequestSchema,
    feature: FEATURE_FLAGS.fileServer,
    sensitivity: 'access',
    idempotent: true,
    examples: [{ params: { id: PROJECT }, body: { serverId: SERVER, folder: 'Projekte/2024_017 Lindengasse' } }],
    load: () => import('@/app/api/projects/[id]/server-folders/route'),
  },
  {
    name: 'file-servers-get',
    domain: 'organization',
    summary: 'List the office’s own file servers that are connected',
    description:
      'Every file server the office connected: name, system, who connected it, when it was last seen and whether it is reachable now, the folders it shares, how far ' +
      'its files are read, and which folder is linked to which project; and `invitations`, the links that still connect one, with who made each and until when it ' +
      'holds, never the link itself. A person connects a server, with a code or a link from the office’s settings: no agent makes either. Needs an administrator of the office.',
    method: 'GET',
    path: '/api/organization/file-servers',
    spansProjects: 'always',
    feature: FEATURE_FLAGS.fileServer,
    load: () => import('@/app/api/organization/file-servers/route'),
  },
  {
    name: 'file-server-invitation-withdraw',
    domain: 'organization',
    summary: 'Withdraw an open link to connect a file server',
    description:
      'Nobody can connect a file server with this link any more. A server that was connected with it stays connected: that ends with ' +
      '`act: file-server-end`. No agent makes a new link, a person does. Needs an administrator of the office.',
    method: 'DELETE',
    path: '/api/organization/file-servers/invitations/[invitationId]',
    params: invitationIdParams,
    feature: FEATURE_FLAGS.fileServer,
    sensitivity: 'access',
    idempotent: true,
    load: () => import('@/app/api/organization/file-servers/invitations/[invitationId]/route'),
  },
  {
    name: 'file-server-disconnect',
    domain: 'organization',
    summary: 'Disconnect one of the office’s file servers',
    description:
      'The server’s access is dead at once: nobody sees its folders until an administrator connects the same machine again, and then every ' +
      'folder is back in its project. Nothing on the server changes, and copies in projects stay. For a server that never comes back ' +
      '`forgetFolders: true` also takes it off the list and forgets which project each of its folders belongs to: only when the person says so. ' +
      'Needs an administrator of the office.',
    method: 'DELETE',
    path: '/api/organization/file-servers/[serverId]',
    params: serverParams,
    query: disconnectQuerySchema,
    feature: FEATURE_FLAGS.fileServer,
    sensitivity: 'access',
    idempotent: true,
    load: () => import('@/app/api/organization/file-servers/[serverId]/route'),
  },
] as const satisfies readonly AgentOperation[]
