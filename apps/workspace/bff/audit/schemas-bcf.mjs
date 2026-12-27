// The audit schemas of a model's marks leaving and entering as a BCF file, spread into
// `AUDIT_SCHEMAS` (`./schemas.mjs`, whose header holds the rules every entry follows).

export const BCF_AUDIT_SCHEMAS = /** @type {const} */ ({
  'document.annotations.bcf_exported': {
    targets: [{ type: 'document' }],
    metadata: { version: 'string', scope: 'string', topicCount: 'number', snapshotCount: 'number' },
  },
  'document.annotations.bcf_imported': {
    targets: [{ type: 'document' }],
    metadata: {
      version: 'string',
      importId: 'string',
      topicCount: 'number',
      createdCount: 'number',
      updatedCount: 'number',
      unchangedCount: 'number',
      skippedCount: 'number',
      failedCount: 'number',
    },
  },
})
