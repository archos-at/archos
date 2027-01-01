import type { Feature } from '../feature'

export const CHAT = {
  'chat.ask': {
    opens: '/app/projects/[id]/chat',
    uses: ['chat_message_sent', 'answer_completed', 'answer_retry_thorough', { event: 'answer_finished', where: { door: ['chat'] } }],
    visits: ['/app/chat', '/app/personal', '/app/personal/chat', '/app/projects/[id]/chat', '/app/projects/[id]/history'],
    clicks: [
      'effort-dial-trigger', 'palette-ask', 'project-starter-ask', 'project-briefing-documents', 'chat-question-choose', 'chat-question-skip', 'chat-question-back',
      'chat-question-forward', 'chat-question-dismiss', 'chat-question-send', 'follow-up-ask', 'answer-offer-take',
    ],
    operations: [
      'conversation-list', 'conversation-create', 'conversation-get', 'conversation-update', 'conversation-delete',
      'conversation-delete-all', 'conversation-message-list', 'conversation-message-add', 'conversation-message-update',
      'conversation-message-changes', 'conversation-message-usage', 'conversation-read-mark', 'conversation-title-generate',
    ],
    proof: 'ui/features/chat/hooks/use-websocket-chat.spec.ts',
  },
  'chat.sources': {
    uses: ['citation_opened', 'viewer_action_outcome', 'viewer_actions_auto_changed'],
    clicks: ['citation-peek-download'],
    agentTools: ['show_in_viewer', 'surface_documents'],
    operations: ['conversation-answer-trail-list'],
    proof: 'ui/features/chat/components/AnswerSourcesRow.spec.tsx',
  },
  'chat.similar_passages': {
    uses: ['similar_passages_searched', 'similar_passage_opened'],
    clicks: ['similar-passage-open', 'pdf-find-similar'],
    operations: ['passage-similar-search'],
    proof: 'ui/features/similar-passages/components/similar-passages-panel.spec.tsx',
  },
  'chat.feedback': {
    uses: ['answer_feedback_submitted'],
    operations: ['answer-feedback-list', 'answer-feedback-submit', 'answer-feedback-retract'],
    proof: 'ui/features/chat/components/AnswerFeedback.spec.tsx',
  },
  'chat.export': {
    uses: [{ event: 'report_exported', where: { kind: ['answer'] } }],
    clicks: ['chat-copy-with-sources', 'chat-copy-answer', 'answer-share', 'search-export'],
    operations: ['conversation-message-export'],
    proof: 'ui/features/chat/components/AnswerActions.share.spec.tsx',
  },
  'chat.views': {
    clicks: [
      'html-view-fullscreen', 'html-view-expand', 'html-view-link-cancel', 'html-view-zoom-in', 'html-view-zoom-out',
      'html-view-zoom-reset', 'html-view-download', 'html-view-link-open', 'html-view-mode-view', 'html-view-mode-source',
      'html-code-fence-view', 'html-code-fence-source',
    ],
    agentTools: ['show_view'],
    operations: ['diagram-file'],
    proof: 'ui/features/html-views/html-view.spec.tsx',
  },
  'chat.attachments': {
    uses: [{ event: 'document_uploaded', where: { source: ['chat'] } }],
    operations: ['session-document-list', 'session-document-delete', 'session-document-upload'],
    proof: 'bff/session-documents/service.spec.ts',
  },
  'chat.dictation': {
    uses: ['dictation_used'],
    clicks: ['dictation-start', 'dictation-stop'],
    proof: 'bff/dictation/service.spec.ts',
  },
  'chat.skills': {
    flags: ['skills'],
    uses: ['skill_activated'],
    proof: 'ui/features/layout/components/InputArea.slash.spec.tsx',
  },
  'chat.proposals': {
    uses: [{ event: 'proposal_decided', where: { kind: ['operation'] } }],
    agentTools: ['ask_user'],
    operations: ['proposal-list', 'proposal-create', 'proposal-get', 'proposal-apply', 'proposal-dismiss', 'agent-change-undo'],
    proof: 'ui/features/cards/components/ProposalReceipts.spec.tsx',
  },
  'chat.research': {
    retired: true,
    flags: ['deep-research'],
    uses: [{ event: 'job_run_finished', where: { output: ['deep-research'] } }],
    visits: ['/app/projects/[id]/research'],
    proof: 'bff/tasks/service.spec.ts',
  },
} as const satisfies Record<`chat.${string}`, Feature>
