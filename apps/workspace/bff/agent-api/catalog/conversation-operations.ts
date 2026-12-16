import { mergeOperations } from '../variants'
import { collaborationOperations } from './collaboration'
import { consultOperations } from './consult'
import { conversationsOperations } from './conversations'
import { MERGED_ROUTES } from './merged-routes'
import { reviewOperations } from './review'
import { routeNamed } from './route-named'
import { PRODUCT_NAME } from '@/lib/brand'

const ROUTES = [...conversationsOperations, ...collaborationOperations, ...consultOperations, ...reviewOperations] as const

type ConversationRouteName = (typeof ROUTES)[number]['name']

const route = <const N extends ConversationRouteName>(name: N) => routeNamed(ROUTES, name)

const CONVERSATION_GET = MERGED_ROUTES['conversation-get']
const CONVERSATION_CHANGE = MERGED_ROUTES['conversation-change']
const MESSAGE_CHANGE = MERGED_ROUTES['conversation-message-change']
const AGENT_ASK = MERGED_ROUTES['agent-ask']
const FEEDBACK_GET = MERGED_ROUTES['feedback-get']
const FEEDBACK_CHANGE = MERGED_ROUTES['feedback-change']

const ONE_VALUE = 'describe-operation with `variant` shows one value’s input.'

const CONVERSATION_ID = '`params.id` is a conversation id (`s_` plus a UUID with underscores) from `view: list`'

export const conversationGet = mergeOperations({
  name: 'conversation-get',
  domain: 'conversations',
  summary: 'Read conversations (chats): the list, one, its messages, what an answer read or changed, its files, drafts and votes',
  description:
    `The conversations (Chats, Unterhaltungen) the person may open. ${CONVERSATION_ID}; \`params.messageId\` from ` +
    '`view: messages`. `view`: `list` their own and shared ones, most recently active first, narrowed by project and ' +
    'paged; `one` (the default) one conversation’s title, project, visibility, when the agent answers and ' +
    'the person’s role; `messages` its newest messages, earlier ones by cursor, with citations, steps or metadata on ' +
    'request; `answer-trail` per answer the projects and folders it read; `message-changes` what one answer changed, ' +
    'each with the id its undo takes; `message-export` one answer as a Word file; `awaiting` the colleagues it waits ' +
    'on (open mentions); `files` the files attached to it (`query.conversationId`); `draft` a draft the agent' +
    ' wrote and has not filed, by the `path` its card names, `draft-bytes` that file’s bytes, `draft-pdf` a Word, ' +
    'Excel or PowerPoint draft as a PDF; `votes` the person’s own votes on its answers (`query.conversationId`). ' +
    'Start, rename or delete with conversation-change; write messages, votes and drafts with ' +
    'conversation-message-change. ' +
    ONE_VALUE,
  discriminator: 'view',
  defaultValue: 'one',
  variants: {
    list: route(CONVERSATION_GET.list),
    one: route(CONVERSATION_GET.one),
    messages: route(CONVERSATION_GET.messages),
    'answer-trail': route(CONVERSATION_GET['answer-trail']),
    'message-changes': route(CONVERSATION_GET['message-changes']),
    'message-export': route(CONVERSATION_GET['message-export']),
    'message-usage': route(CONVERSATION_GET['message-usage']),
    awaiting: route(CONVERSATION_GET.awaiting),
    files: route(CONVERSATION_GET.files),
    draft: route(CONVERSATION_GET.draft),
    'draft-bytes': route(CONVERSATION_GET['draft-bytes']),
    'draft-pdf': route(CONVERSATION_GET['draft-pdf']),
    votes: route(CONVERSATION_GET.votes),
  },
})

export const conversationChange = mergeOperations({
  name: 'conversation-change',
  domain: 'conversations',
  summary: 'Start, rename, reconfigure or delete conversations (chats); open the one about a document; stop waiting on a colleague',
  description:
    `Changes conversations (Chats) as the person. ${CONVERSATION_ID}. \`act\`: \`create\` starts an empty private one ` +
    'under an id you choose, in a project or about a document, optionally temporary (nothing from it is kept in ' +
    'memory); `open-for-document` returns the person’s own conversation about a document (`params.id`, a document ' +
    'id), created the first time; `update` renames it, makes it temporary or sets when the agent answers; ' +
    '`release-mention` lets a thread carry on without the colleague it waits on (`params.requestId` from ' +
    'conversation-get `view: awaiting`); `delete` deletes one with its messages for everyone, for good; ' +
    '`delete-all` deletes every chat the person started on one side (personal, or one project), for good, keeping ' +
    'held ones. Messages and votes: conversation-message-change. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    create: route(CONVERSATION_CHANGE.create),
    'open-for-document': route(CONVERSATION_CHANGE['open-for-document']),
    update: route(CONVERSATION_CHANGE.update),
    'mark-read': route(CONVERSATION_CHANGE['mark-read']),
    'generate-title': route(CONVERSATION_CHANGE['generate-title']),
    'release-mention': route(CONVERSATION_CHANGE['release-mention']),
    delete: route(CONVERSATION_CHANGE.delete),
    'delete-all': route(CONVERSATION_CHANGE['delete-all']),
  },
})

export const conversationMessageChange = mergeOperations({
  name: 'conversation-message-change',
  domain: 'conversations',
  summary: 'Write in a conversation: store a message, record card decisions, vote on an answer, file or delete a draft, remove an attachment',
  description:
    `Writes inside one conversation. ${CONVERSATION_ID}. \`act\`: \`add\` stores one message or several under ids ` +
    'you supply, mentioning colleagues (ids from people-list `of: mention-candidates`), and opens no turn of the ' +
    'agent; `update` records the person’s decisions on an answer’s cards and its details ' +
    '(`params.messageId`); `vote` gives an answer thumbs up or down, a down-vote with its reason, and voting again ' +
    'replaces it; `vote-retract` takes the vote back; `draft-file` files a draft (`path` from its card) into the ' +
    'project at once, or updates what was filed from it; `draft-delete` removes a draft, what was filed from it ' +
    'stays; `attachment-remove` deletes a file attached to the conversation, for good (`params.id`, its document id ' +
    'from conversation-get `view: files`). Read them with conversation-get. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    add: route(MESSAGE_CHANGE.add),
    update: route(MESSAGE_CHANGE.update),
    vote: route(MESSAGE_CHANGE.vote),
    'vote-retract': route(MESSAGE_CHANGE['vote-retract']),
    'draft-file': route(MESSAGE_CHANGE['draft-file']),
    'draft-delete': route(MESSAGE_CHANGE['draft-delete']),
    'attachment-remove': route(MESSAGE_CHANGE['attachment-remove']),
  },
})

export const agentAsk = mergeOperations({
  name: 'agent-ask',
  domain: 'conversations',
  summary: 'Ask ' + PRODUCT_NAME + ' a question and get its answer with sources, or stop it working on one',
  description:
    'Asks ' + PRODUCT_NAME + ', the office’s own agent, as the signed-in person: it answers from the office’s ' +
    'documents, the project’s files and building law, with sources, and may file a document. `act`: `ask` (the ' +
    'default) puts `body.question`, in a project with `projectId` (from project-list), about one document or one ' +
    'place on a page with `focus`, or follows up an earlier ask with its `conversationId`; it waits for the answer ' +
    'and answers "completed", or "submitted"/"working" with the ask id to read with agent-ask-get at once. `cancel` ' +
    'stops an ask still "submitted" or "working" (`params.id`, the ask id); what it wrote stays. Uses the ' +
    'organization’s model budget. ' +
    ONE_VALUE,
  discriminator: 'act',
  defaultValue: 'ask',
  variants: {
    ask: route(AGENT_ASK.ask),
    cancel: route(AGENT_ASK.cancel),
  },
})

export const feedbackGet = mergeOperations({
  name: 'feedback-get',
  domain: 'conversations',
  summary: 'Read product feedback reports to the product team: your own, the office’s, or one report’s thread',
  description:
    'Product feedback (bug reports, ideas, praise, questions) sent to the product team, each a ticket. ' +
    '`view`: `mine` (the default) the person’s own reports, newest first, with ticket status and whether the team ' +
    'replied since they last read; `office` every report of the organization with its reporter (needs ' +
    '`org:settings:manage`); `thread` one report’s conversation with the team, oldest first (`params.reportId` from ' +
    'either list). `resolved` is done, any other status an active case. Pages by `nextCursor`. Send or answer with ' +
    'feedback-change; a vote on an answer is conversation-message-change. ' +
    ONE_VALUE,
  discriminator: 'view',
  defaultValue: 'mine',
  variants: {
    mine: route(FEEDBACK_GET.mine),
    office: route(FEEDBACK_GET.office),
    thread: route(FEEDBACK_GET.thread),
  },
})

export const feedbackChange = mergeOperations({
  name: 'feedback-change',
  domain: 'conversations',
  summary: 'Send product feedback to the product team, or answer the team on a report',
  description:
    '`act`: `report` sends a bug report, idea, praise or question to the product team and opens a ' +
    'ticket; `reply` posts the person’s answer on one of their own reports (`params.reportId` from feedback-get), ' +
    'refused (409) when it has no ticket to answer on. Not an answer vote: that is conversation-message-change ' +
    '`act: vote`. ' +
    ONE_VALUE,
  discriminator: 'act',
  variants: {
    report: route(FEEDBACK_CHANGE.report),
    reply: route(FEEDBACK_CHANGE.reply),
  },
})

export const conversationMergedOperations = [
  conversationGet,
  conversationChange,
  conversationMessageChange,
  agentAsk,
  feedbackGet,
  feedbackChange,
] as const
