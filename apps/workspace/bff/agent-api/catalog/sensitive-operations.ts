import { mergeOperations } from '../variants'
import { collaborationOperations } from './collaboration'
import { connectorOperations } from './connectors'
import { foldersOperations } from './folders'
import { mailOperations } from './mail'
import { MERGED_ROUTES } from './merged-routes'
import { organizationOperations } from './organization'
import { organizationInvitationOperations } from './organization-invitations'
import { projectsOperations } from './projects'
import { reviewOperations } from './review'
import { reviewGuestOperations } from './review-guests'
import { routeNamed } from './route-named'

const ROUTES = [
  ...projectsOperations,
  ...collaborationOperations,
  ...foldersOperations,
  ...organizationOperations,
  ...organizationInvitationOperations,
  ...connectorOperations,
  ...reviewOperations,
  ...reviewGuestOperations,
  ...mailOperations,
] as const

type SensitiveRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends SensitiveRouteName>(name: N) => routeNamed(ROUTES, name)

const ACCESS_CHANGE = MERGED_ROUTES['access-change']
const CONTROL_CHANGE = MERGED_ROUTES['control-change']
const ORGANIZATION_SECRET_CHANGE = MERGED_ROUTES['organization-secret-change']

export const accessChange = mergeOperations({
  name: 'access-change',
  domain: 'collaboration',
  summary: 'Change who may see or work on what: project members, shared conversations and documents, who may open a folder, the office’s roles, review guests from outside',
  description:
    'Every `act` widens or narrows someone’s access, so each runs only on the person’s own yes, and an outside agent ' +
    'is offered it only once the office has switched such changes on for agents. Read who has access now with ' +
    'people-list first. On a project (`projectId` from project-list): `member-add` gives an office member a project ' +
    'role, or clears it, by `organizationMembershipId` from people-list `of: project-members`; `member-remove` ends ' +
    'one role assignment from that list. On a conversation or document (`resourceType`, `resourceId`): ' +
    '`grant` gives a person from people-list `of: share-candidates` a role on it; `grant-change` changes the role of ' +
    'someone people-list `of: shares` names; `revoke` takes their access away, or lets the person leave; ' +
    '`visibility` sets who beyond the invited may see it: only them, the project or the whole office. ' +
    '`folder-access` replaces who may open a project folder (`folderId` from folder-list), read first with ' +
    'people-list `of: folder-access`. `invite` mails a colleague (`email`) an invitation to the office, listed until they join by ' +
    'people-list `of: invitations`. The office’s own roles, as people-list `of: roles` lists them: `role-create`, ' +
    '`role-update`, `role-delete`. On a drawing’s review (`id`, a document id): `guest-revoke` ends a ' +
    'guest’s link from people-list `of: review-guests`. The door marks every act destructive; `member-remove`, ' +
    '`revoke`, `role-delete` and `guest-revoke` take access away.',
  valueText: {
    'guest-invite':
      '`guest-invite` gives someone outside the office a link to a drawing’s review sheet (`id`, a document id).',
  },
  discriminator: 'act',
  variants: {
    'member-add': route(ACCESS_CHANGE['member-add']),
    'member-remove': route(ACCESS_CHANGE['member-remove']),
    grant: route(ACCESS_CHANGE.grant),
    'grant-change': route(ACCESS_CHANGE['grant-change']),
    revoke: route(ACCESS_CHANGE.revoke),
    visibility: route(ACCESS_CHANGE.visibility),
    'folder-access': route(ACCESS_CHANGE['folder-access']),
    invite: route(ACCESS_CHANGE.invite),
    'role-create': route(ACCESS_CHANGE['role-create']),
    'role-update': route(ACCESS_CHANGE['role-update']),
    'role-delete': route(ACCESS_CHANGE['role-delete']),
    'guest-invite': route(ACCESS_CHANGE['guest-invite']),
    'guest-revoke': route(ACCESS_CHANGE['guest-revoke']),
  },
})

export const controlChange = mergeOperations({
  name: 'control-change',
  domain: 'organization',
  summary: 'Turn a safeguard down: release a legal hold, let held uploads through screening, follow an email thread so its replies are filed',
  description:
    'Every `act` lowers a safeguard of the office’s data, so each runs only on the person’s own yes, and an outside ' +
    'agent is offered it only once the office has switched such changes on for agents; the door marks every act ' +
    'destructive. `hold-release` lifts a legal hold (`id` from organization-get `view: holds`), so the held ' +
    'data can be purged again on its normal schedule; it needs the compliance permission. `quarantine-allow` lets ' +
    'one held upload through screening (`id`, a document id from document-list `view: quarantine`); ' +
    '`quarantine-decide` allows, deletes or rechecks up to 50 of them at once; both need the reviewer permission ' +
    'and neither can be taken back. `thread-follow` is the person’s standing decision that later replies to an ' +
    'email thread (`projectId`, and `threadId` from mail-get `view: threads`) are filed as ' +
    'them; mail-thread-change `act: unfollow` ends it. The office’s privacy, screening and retention policies are ' +
    'set by a person in Settings. Place a hold with organization-change `act: hold-place`.',
  discriminator: 'act',
  variants: {
    'hold-release': route(CONTROL_CHANGE['hold-release']),
    'quarantine-allow': route(CONTROL_CHANGE['quarantine-allow']),
    'quarantine-decide': route(CONTROL_CHANGE['quarantine-decide']),
    'thread-follow': route(CONTROL_CHANGE['thread-follow']),
    zdr: route(CONTROL_CHANGE.zdr),
    'upload-screening': route(CONTROL_CHANGE['upload-screening']),
    'project-upload-screening': route(CONTROL_CHANGE['project-upload-screening']),
    'confidential-release': route(CONTROL_CHANGE['confidential-release']),
    'member-connectors': route(CONTROL_CHANGE['member-connectors']),
    'deleted-folder-content': route(CONTROL_CHANGE['deleted-folder-content']),
    'model-sharing': route(CONTROL_CHANGE['model-sharing']),
    'download-log-retention': route(CONTROL_CHANGE['download-log-retention']),
    'web-search': route(CONTROL_CHANGE['web-search']),
  },
})

export const organizationSecretChange = mergeOperations({
  name: 'organization-secret-change',
  domain: 'organization',
  summary: 'The office’s secrets: list, connect, check or revoke its own AI provider keys, choose whose key runs, get a link to the audit log',
  description:
    'Credentials the office holds; every change is the person’s own decision and runs only on their yes. `list` shows ' +
    'the office’s provider keys as metadata (provider, label, status, a masked hint, a fingerprint) and which `mode` ' +
    'runs, never a key; `create` checks a key the person gives against the provider, stores it encrypted and makes it ' +
    'the active one, `rotatedFrom` naming the key it replaces; `verify` asks the provider whether a key still works; ' +
    '`revoke` revokes one (`id` from `list`), and answers fall back to the platform within a minute; ' +
    '`provider-mode` chooses between the office’s key and the platform without deleting the stored key. These need ' +
    'org:models:manage and the byok-llm feature. `audit-portal-link` makes a short-lived, single-use link to the ' +
    'identity provider’s audit log of this office, for the person to open; it needs org:audit:view. No answer ever ' +
    'carries a key back: ask the person for one, never invent or reuse one. The door marks every act destructive.',
  discriminator: 'act',
  variants: {
    list: route(ORGANIZATION_SECRET_CHANGE.list),
    create: route(ORGANIZATION_SECRET_CHANGE.create),
    verify: route(ORGANIZATION_SECRET_CHANGE.verify),
    revoke: route(ORGANIZATION_SECRET_CHANGE.revoke),
    'provider-mode': route(ORGANIZATION_SECRET_CHANGE['provider-mode']),
    'audit-portal-link': route(ORGANIZATION_SECRET_CHANGE['audit-portal-link']),
  },
})

export const sensitiveMergedOperations = [accessChange, controlChange, organizationSecretChange] as const
