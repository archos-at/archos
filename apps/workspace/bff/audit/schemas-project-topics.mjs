// The audit schemas of a project's topics and of the mail threads and mails put under them
// (KAN-34), spread into `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const PROJECT_TOPIC_AUDIT_SCHEMAS = /** @type {const} */ ({
  'project.topic.added': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string' },
  },
  'project.topic.changed': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string' },
  },
  'project.topic.deleted': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string' },
  },
  'project.topic.merged': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', intoTopicId: 'string' },
  },
  'project.topic.split': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', newTopicId: 'string', threads: 'number', mails: 'number' },
  },
  'project.topic.thread_linked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', threadId: 'string' },
  },
  'project.topic.thread_unlinked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', threadId: 'string' },
  },
  'project.topic.mail_linked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', threadId: 'string', entryId: 'string' },
  },
  'project.topic.mail_unlinked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', threadId: 'string', entryId: 'string' },
  },
  'project.topic.agreement_marked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', agreementId: 'string', entryId: 'string', confirmed: 'boolean' },
  },
  'project.topic.agreement_confirmed': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', agreementId: 'string', entryId: 'string' },
  },
  'project.topic.agreement_revoked': {
    targets: [{ type: 'project' }],
    metadata: { topicId: 'string', agreementId: 'string', entryId: 'string', wasAgreed: 'boolean' },
  },
})
