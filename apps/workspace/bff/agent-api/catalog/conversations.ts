import { z } from 'zod'
import { formatCitationsSchema } from '@/lib/citations/citation-wire'
import {
  createConversationSchema,
  createMessagesSchema,
  deleteOwnConversationsQuerySchema,
  draftPreviewQuerySchema,
  fileDraftBodySchema,
  generateTitleSchema,
  listConversationsQuerySchema,
  listAnswerTrailsQuerySchema,
  listMessagesQuerySchema,
  markReadSchema,
  updateConversationSchema,
  updateMessageSchema,
} from '@/lib/conversations/conversation-wire'
import {
  conversationFeedbackQuerySchema,
  retractAnswerFeedbackQuerySchema,
  upsertAnswerFeedbackSchema,
} from '@/lib/feedback/types'
import {
  listOfficeProductFeedbackQuerySchema,
  listOwnProductFeedbackQuerySchema,
  replyToProductFeedbackSchema,
  submitProductFeedbackSchema,
} from '@/lib/product-feedback/types'
import { passageCheckSchema } from '@/lib/passage-check/wire'
import { similarPassagesRequestSchema } from '@/lib/similar-passages/types'
import { answerAnnotationQuerySchema, answerAnnotationRequestSchema } from '@/lib/annotations/answer-annotation-wire'
import type { AgentOperation } from '../operation'
import { generatedRows } from '../ai-generated-meta'
import { PRODUCT_NAME } from '@/lib/brand'

const conversationParams = z.object({
  id: z.string().describe('The conversation id (`s_` plus a UUID with underscores), from conversation-get `view: list`.'),
})

const feedbackReportParams = z.object({
  reportId: z.guid().describe('The feedback report id (a UUID), from feedback-get `view: mine`.'),
})

const messageParams = z.object({
  id: z.string().describe('The conversation id, from conversation-get `view: list`.'),
  messageId: z.string().describe('The message id (a UUID), from conversation-get `view: messages`.'),
})

export const conversationsOperations = [
  {
    name: 'conversation-list',
    domain: 'conversations',
    links: 'conversation',
    summary: 'List the conversations the person can see',
    description:
      'The conversations the person may open, their own and shared ones, most recently active first, with id, title, project and ' +
      'what calls the person there: a question that waits for them, or an answer they have not read. Narrow with projectId (from project-list) and place; page with `nextCursor`. ' +
      'Its ids feed conversation-get `view: one` and `view: messages`.',
    method: 'GET',
    path: '/api/conversations',
    query: listConversationsQuerySchema,
    spansProjects: 'unlessScoped',
    load: () => import('@/app/api/conversations/route'),
  },
  {
    name: 'conversation-create',
    domain: 'conversations',
    links: 'conversation',
    summary: 'Start a new conversation',
    description:
      'Creates an empty private conversation, optionally in a project (projectId from project-list) or about one document, ' +
      'and optionally `temporary` (nothing from it is kept in memory). ' +
      'You choose the id: `s_` plus a UUID with underscores. Returns it. Share it deliberately afterwards.',
    method: 'POST',
    path: '/api/conversations',
    body: createConversationSchema,
    load: () => import('@/app/api/conversations/route'),
  },
  {
    name: 'conversation-get',
    domain: 'conversations',
    links: 'conversation',
    summary: 'Read one conversation',
    description:
      'One conversation: title, project, visibility, engagement mode (when ' + PRODUCT_NAME + ' answers) and the person’s role. Messages: conversation-get `view: messages`.',
    method: 'GET',
    path: '/api/conversations/[id]',
    params: conversationParams,
    load: () => import('@/app/api/conversations/[id]/route'),
  },
  {
    name: 'conversation-update',
    domain: 'conversations',
    links: 'conversation',
    summary: 'Rename a conversation, make it temporary, or change when ' + PRODUCT_NAME + ' answers',
    description:
      'Sets `title` (owner role), `temporary` (owner role) and/or the `engagement` mode that decides when ' + PRODUCT_NAME + ' answers (collaborator role); at least one. ' +
      'A temporary conversation keeps nothing in project, organization or personal memory; switching it off keeps nothing from earlier turns. Returns it.',
    method: 'PATCH',
    path: '/api/conversations/[id]',
    params: conversationParams,
    body: updateConversationSchema,
    idempotent: true,
    load: () => import('@/app/api/conversations/[id]/route'),
  },
  {
    name: 'conversation-delete',
    domain: 'conversations',
    summary: 'Delete a conversation',
    description:
      'Deletes a conversation and its messages for everyone in it, permanently. The answer is the same whether or not the id was real.',
    method: 'DELETE',
    path: '/api/conversations/[id]',
    params: conversationParams,
    load: () => import('@/app/api/conversations/[id]/route'),
  },
  {
    name: 'conversation-delete-all',
    domain: 'conversations',
    summary: 'Delete all of the person’s own chats on one side',
    description:
      'Deletes, permanently, every chat the person started on one side: `place=personal` takes the chats started on the personal side, ' +
      '`place=project` with `projectId` the chats in that project. Chats others started, shared ones included, and the other side stay. ' +
      'A chat under a legal hold is kept and named in `held`; `deleted` lists the ids that are gone from every list at once and are erased in the background.',
    method: 'DELETE',
    path: '/api/conversations',
    query: deleteOwnConversationsQuerySchema,
    destructive: true,
    load: () => import('@/app/api/conversations/route'),
  },
  {
    name: 'conversation-message-list',
    domain: 'conversations',
    summary: 'Read the messages of a conversation',
    description:
      'The newest messages of a conversation, oldest first within the page; earlier ones via `nextCursor`. Each has' +
      ' id, role, content, author, time and mentions; an assistant’s content is Markdown with its cards and project' +
      ' values resolved. `include` adds citations, steps or metadata. Ids feed conversation-get `view: message-changes`. ' +
      '`withheldFrom`, when present, is the first message left out; it and every later one are withheld, because ' +
      'from that turn the chat rests on a source the person may not open.',
    method: 'GET',
    path: '/api/conversations/[id]/messages',
    params: conversationParams,
    query: listMessagesQuerySchema,
    generatedContent: generatedRows('messages', (message) => message.role === 'assistant'),
    load: () => import('@/app/api/conversations/[id]/messages/route'),
  },
  {
    name: 'conversation-answer-trail-list',
    domain: 'conversations',
    summary: 'Read what each answer of a conversation read',
    description:
      'Per answer, oldest first within the page, earlier ones through `nextCursor`: the projects and folders it read, each named ' +
      'only where the person may open it and otherwise withheld, and whether personal memory or the person’s own shelf was in play. ' +
      'Answers from before these records exist have no entry.',
    method: 'GET',
    path: '/api/conversations/[id]/answers/trail',
    params: conversationParams,
    query: listAnswerTrailsQuerySchema,
    load: () => import('@/app/api/conversations/[id]/answers/trail/route'),
  },
  {
    name: 'conversation-message-add',
    domain: 'conversations',
    summary: 'Store a message in a conversation',
    description:
      'Appends one message, or an array of them, to a thread the person may write in; you supply each id. `mentions` ' +
      '(ids from people-list `of: mention-candidates`) address colleagues, who get an inbox item. Stores only: it opens no ' +
      'turn with ' + PRODUCT_NAME + '. Returns the stored rows.',
    method: 'POST',
    path: '/api/conversations/[id]/messages',
    params: conversationParams,
    body: createMessagesSchema,
    flatNames: { 'body.id': 'messageId' },
    load: () => import('@/app/api/conversations/[id]/messages/route'),
  },
  {
    name: 'conversation-message-update',
    domain: 'conversations',
    summary: 'Record a card decision or details on an answer',
    description:
      'Saves the person’s decisions on an answer’s cards (`cardInteractions`, keyed like `memory_proposal-0`) and its ' +
      'details (`provenance`, `promptState`, `stages`). Provide at least one field. The service whitelists the free-form parts. A proposal is decided on its own card, not here.',
    method: 'PATCH',
    path: '/api/conversations/[id]/messages/[messageId]',
    params: messageParams,
    body: updateMessageSchema,
    idempotent: true,
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/route'),
  },
  {
    name: 'conversation-message-changes',
    domain: 'conversations',
    summary: 'List what one answer changed',
    description:
      'The changes ' + PRODUCT_NAME + ' made while producing one answer, each as it stands now, with `canUndo`. Changes on ' +
      'documents the person may not see are left out. Each change carries the id the person’s undo takes.',
    method: 'GET',
    path: '/api/conversations/[id]/messages/[messageId]/changes',
    params: messageParams,
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/changes/route'),
  },
  {
    name: 'conversation-message-usage',
    domain: 'conversations',
    summary: 'Read what one answer cost',
    description:
      'The credits billed for one answer (or tokens, on the organization’s own key) with the token split. ' +
      'Returns `{ usage: null }` when no ledger row names the answer.',
    method: 'GET',
    path: '/api/conversations/[id]/messages/[messageId]/usage',
    params: messageParams,
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/usage/route'),
  },
  {
    name: 'conversation-read-mark',
    domain: 'conversations',
    summary: 'Mark a conversation read',
    description:
      'Moves the person’s read marker to now, or to `lastReadMessageId`, and clears the thread’s inbox items. Empty object: mark all read.',
    method: 'POST',
    path: '/api/conversations/[id]/read',
    params: conversationParams,
    body: markReadSchema,
    idempotent: true,
    load: () => import('@/app/api/conversations/[id]/read/route'),
  },
  {
    name: 'conversation-title-generate',
    domain: 'conversations',
    summary: 'Let ' + PRODUCT_NAME + ' name a conversation',
    description:
      'Generates a short title and topic tags from the opening exchange (up to 20 messages with role and content) ' +
      'and saves them on the conversation. Pass `locale` for the title’s language. Returns the stored title.',
    method: 'POST',
    path: '/api/conversations/[id]/generate-title',
    params: conversationParams,
    body: generateTitleSchema,
    load: () => import('@/app/api/conversations/[id]/generate-title/route'),
  },
  {
    name: 'conversation-draft-get',
    domain: 'conversations',
    summary: 'Read an unfiled draft ' + PRODUCT_NAME + ' wrote',
    description:
      'One draft in the conversation’s working directory, to read before filing; `path` is the one the answer’s card names. `filing` says where it is filed, null when nowhere. To keep it: conversation-message-change `act: draft-file`.',
    method: 'GET',
    path: '/api/conversations/[id]/draft',
    params: conversationParams,
    query: draftPreviewQuerySchema,
    load: () => import('@/app/api/conversations/[id]/draft/route'),
  },
  {
    name: 'conversation-draft-download',
    domain: 'conversations',
    summary: 'Get the bytes of a file in a conversation’s working directory',
    description:
      'The raw bytes of one file in the conversation’s working directory (a Word, Excel, PowerPoint, PDF, SVG, PNG or CSV file a ' +
      'script made, or a Markdown draft), as an attached resource (base64 `blob`) up to 5 MiB; `path` is the one the answer’s card names.',
    method: 'GET',
    path: '/api/conversations/[id]/draft/download',
    params: conversationParams,
    query: draftPreviewQuerySchema,
    binaryResponse: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/pdf',
      'image/*',
      'text/csv',
      'text/markdown',
      'text/plain',
      'application/json',
      'application/octet-stream',
    ],
    load: () => import('@/app/api/conversations/[id]/draft/download/route'),
  },
  {
    name: 'conversation-draft-rendition-get',
    domain: 'conversations',
    summary: 'Read a Word, Excel or PowerPoint draft as a PDF',
    description:
      'The PDF of one Word, Excel, PowerPoint or PDF file in the conversation’s working directory, converted for reading, as an ' +
      'attached resource (base64 `blob`) up to 5 MiB. 422 for any other type; 503 when no PDF can be made right now.',
    method: 'GET',
    path: '/api/conversations/[id]/draft/rendition',
    params: conversationParams,
    query: draftPreviewQuerySchema,
    binaryResponse: ['application/pdf'],
    load: () => import('@/app/api/conversations/[id]/draft/rendition/route'),
  },
  {
    name: 'conversation-draft-file',
    domain: 'conversations',
    summary: 'File a draft into the project, or update what was filed from it',
    description:
      'Files a draft (path from its card) into the project at once, as made by the agent, not proposed: into `folderId` or ' +
      'the folder named `folder`, under `name`; again after a change, it updates the filed document. 409 `same-name`: ' +
      '`force` once the person confirmed. 409 `changed-in-project`: a person edited the filed copy; only they decide ' +
      '`overChanges`.',
    method: 'POST',
    path: '/api/conversations/[id]/draft/file',
    params: conversationParams,
    body: fileDraftBodySchema,
    load: () => import('@/app/api/conversations/[id]/draft/file/route'),
  },
  {
    name: 'conversation-draft-delete',
    domain: 'conversations',
    summary: 'Delete a draft from a conversation',
    description: 'Removes one draft (path from the answer’s card); what was filed from it stays. Only after the person confirmed.',
    method: 'DELETE',
    path: '/api/conversations/[id]/draft',
    params: conversationParams,
    query: draftPreviewQuerySchema,
    load: () => import('@/app/api/conversations/[id]/draft/route'),
  },
  {
    name: 'answer-annotation-draft',
    domain: 'conversations',
    summary: 'Draft an annotation from an answer',
    description:
      'What issue-import `from: answer` would set for one answer (messageId from conversation-get `view: messages`) on one document: ' +
      'the text (the answer’s point and its sources, naming only the document itself, building law and the web), the ' +
      'first place it names on the current version, else the place its question framed, or none; canSet, and alreadySet ' +
      'once it is set there. Changes nothing; show it to the person to edit.',
    method: 'GET',
    path: '/api/conversations/[id]/messages/[messageId]/annotation',
    params: messageParams,
    query: answerAnnotationQuerySchema,
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/annotation/route'),
  },
  {
    name: 'answer-annotation-create',
    domain: 'conversations',
    summary: 'Set an answer as an annotation on a document',
    description:
      'Sets one answer once as an annotation on the document’s current version, visible to everyone who may open it, and ' +
      'returns it with its number. Omitted body and place come from issue-get `view: answer-draft`. Refused: 422 no_place or ' +
      'no_text, 409 already_set (with its id) or version_changed.',
    method: 'POST',
    path: '/api/conversations/[id]/messages/[messageId]/annotation',
    params: messageParams,
    body: answerAnnotationRequestSchema,
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/annotation/route'),
  },
  {
    name: 'answer-feedback-list',
    domain: 'conversations',
    summary: 'Read the person’s votes in a conversation',
    description:
      'The person’s own thumbs-up and thumbs-down votes on answers in one conversation (conversationId from conversation-get `view: list`).',
    method: 'GET',
    path: '/api/feedback/answers',
    query: conversationFeedbackQuerySchema,
    load: () => import('@/app/api/feedback/answers/route'),
  },
  {
    name: 'answer-feedback-submit',
    domain: 'conversations',
    summary: 'Vote on an answer',
    description:
      'Votes on one answer (messageId from conversation-get `view: messages`); voting again replaces the vote. A down-vote feeds ' + PRODUCT_NAME + '’s failure learning: add the reason.',
    method: 'POST',
    path: '/api/feedback/answers',
    body: upsertAnswerFeedbackSchema,
    idempotent: true,
    load: () => import('@/app/api/feedback/answers/route'),
  },
  {
    name: 'answer-feedback-retract',
    domain: 'conversations',
    summary: 'Take back a vote on an answer',
    description:
      'Removes the person’s vote on one answer (messageId from conversation-get `view: votes`). Nothing happens if there ' +
      'is no vote.',
    method: 'DELETE',
    path: '/api/feedback/answers',
    query: retractAnswerFeedbackQuerySchema,
    destructive: true,
    load: () => import('@/app/api/feedback/answers/route'),
  },
  {
    name: 'feedback-report-submit',
    domain: 'conversations',
    summary: 'Send product feedback to the ' + PRODUCT_NAME + ' team',
    description:
      'Sends a bug report, idea, praise or question to the ' + PRODUCT_NAME + ' team and opens a ticket. Not an answer vote (that is conversation-message-change `act: vote`).',
    method: 'POST',
    path: '/api/feedback/reports',
    body: submitProductFeedbackSchema,
    load: () => import('@/app/api/feedback/reports/route'),
  },
  {
    name: 'feedback-report-list',
    domain: 'conversations',
    summary: 'List the person’s own feedback reports',
    description:
      'The person’s own product feedback reports, newest first, each with its ticket status (`resolved` is done, every other ' +
      'status is an active case), ticket number, last activity, and `hasUpdate` when the ' + PRODUCT_NAME + ' team replied or changed the ' +
      'status since the person last read the thread; `updatedCount` counts those on the page. `canViewOffice` says whether ' +
      '`view: office` is open to them. Page with `nextCursor`. Threads: `view: thread`.',
    method: 'GET',
    path: '/api/feedback/reports',
    query: listOwnProductFeedbackQuerySchema,
    load: () => import('@/app/api/feedback/reports/route'),
  },
  {
    name: 'feedback-office-report-list',
    domain: 'conversations',
    summary: 'List every feedback report of the organization',
    description:
      'Every product feedback report filed by anyone in the organization, newest first, with the reporter’s name, ticket ' +
      'status (`resolved` is done, every other status is an active case), ticket number and last activity. Needs ' +
      '`org:settings:manage` (403 otherwise). `mine: false` marks a colleague’s report: its thread reads with ' +
      '`view: thread` but only the reporter can answer it. Page with `nextCursor`.',
    method: 'GET',
    path: '/api/feedback/office-reports',
    query: listOfficeProductFeedbackQuerySchema,
    load: () => import('@/app/api/feedback/office-reports/route'),
  },
  {
    name: 'feedback-thread-get',
    domain: 'conversations',
    summary: 'Read the conversation on one feedback report',
    description:
      'The thread on one feedback report, oldest first: the report as written, the ' + PRODUCT_NAME + ' team’s replies (`author: team`) ' +
      'and the reporter’s answers (`author: reporter`). The person’s own report, or, with `org:settings:manage`, a ' +
      'colleague’s (read-only, `report.mine: false`). Reading it here does not mark it as read: opening it in the app does. `live: false` means the ticket ' +
      'could not be read and only the report is shown.',
    method: 'GET',
    path: '/api/feedback/reports/[reportId]/messages',
    params: feedbackReportParams,
    load: () => import('@/app/api/feedback/reports/[reportId]/messages/route'),
  },
  {
    name: 'feedback-thread-reply',
    domain: 'conversations',
    summary: 'Answer the ' + PRODUCT_NAME + ' team on a feedback report',
    description:
      'Posts the person’s answer on one of their own feedback reports; the ' + PRODUCT_NAME + ' team sees it on the ticket. Refused (409) when ' +
      'the report has no ticket to answer on (`canReply: false` in feedback-get `view: mine`). Returns the updated thread.',
    method: 'POST',
    path: '/api/feedback/reports/[reportId]/messages',
    params: feedbackReportParams,
    body: replyToProductFeedbackSchema,
    load: () => import('@/app/api/feedback/reports/[reportId]/messages/route'),
  },
  {
    name: 'citation-format',
    domain: 'conversations',
    summary: 'Format sources as APA, BibTeX or RIS',
    description:
      'Renders CSL-JSON `items` (the sources of an answer, up to 64) as an APA bibliography, BibTeX or RIS text. ' +
      'Pure formatting: nothing is read or stored. Returns `{ text }`.',
    method: 'POST',
    path: '/api/citations/format',
    body: formatCitationsSchema,
    readOnly: true,
    load: () => import('@/app/api/citations/format/route'),
  },
  {
    name: 'citation-style-get',
    domain: 'conversations',
    summary: 'Read how the office’s country writes a citation',
    description:
      'The citation style released for the office’s home country, per language: which sources are a standard or a law, ' +
      'the line template per kind, the locus and page labels, the edition phrase and the date form. Write references in it. ' +
      'Returns `{ style }`, null while the country has none released.',
    method: 'GET',
    path: '/api/citations/style',
    readOnly: true,
    load: () => import('@/app/api/citations/style/route'),
  },
  {
    name: 'passage-similar-search',
    domain: 'conversations',
    summary: 'Find passages like one in the office’s documents',
    description:
      'Given a passage (its document by id or legal-corpus file name, and its text), finds similar passages in ' +
      'every project and document the person may read, grouped by project and document: how the office handled it ' +
      'before. `projectId` does not narrow the search; it names the project worked in, whose group comes first as ' +
      '`current` (a stored project document’s own project wins). `projectsSearched` counts the projects besides ' +
      'that one.',
    method: 'POST',
    path: '/api/passages/similar',
    body: similarPassagesRequestSchema,
    readOnly: true,
    spansProjects: 'always',
    load: () => import('@/app/api/passages/similar/route'),
  },
  {
    name: 'passage-check',
    domain: 'conversations',
    summary: 'Check that quotes stand in the documents they are taken from, and show the answer with them',
    description:
      'Compares each quote, character for character, with the text of its document: `verbatim` (with the page and where on it), ' +
      '`absent`, `unread` (no text to compare yet, or a held copy), `no-document` or `not-checked` (a licensed copy’s daily checks are used up). Quotes from base knowledge found with knowledge-search ' +
      'are checked by the same ids. Of a licensed copy of a standard an agent learns the verdict and page, never the place on it. ' +
      'Without `page` the whole document is ' +
      'searched. Send your own answer along as `answer`, citing the quotes as [1], [2], before you give the person an answer ' +
      'drawn from their documents: correct what comes back `absent`. It compares words and does not judge whether they support ' +
      'the answer. Stores nothing.',
    method: 'POST',
    path: '/api/passages/check',
    body: passageCheckSchema,
    readOnly: true,
    examples: [
      {
        body: {
          question: 'How wide must the main stair be?',
          answer: 'The fire concept asks for a clear width of 1.20 m [1].',
          quotes: [{ number: 1, documentId: '5b1e7c2a-9d4f-4c3b-8a6e-2f1d0c9b8a7e', page: 3, quote: 'The clear width of the main stair is at least 1.20 m.' }],
        },
      },
    ],
    load: () => import('@/app/api/passages/check/route'),
  },
  {
    name: 'conversation-message-export',
    domain: 'conversations',
    summary: 'Export one saved answer as a Word document',
    description:
      'One answer from ' + PRODUCT_NAME + ' as a .docx with its sources, an attached resource (base64 `blob`) up to 5 MiB. Message ids: conversation-get `view: messages`.',
    method: 'GET',
    path: '/api/conversations/[id]/messages/[messageId]/export',
    params: messageParams,
    binaryResponse: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    load: () => import('@/app/api/conversations/[id]/messages/[messageId]/export/route'),
  },

] as const satisfies readonly AgentOperation[]
