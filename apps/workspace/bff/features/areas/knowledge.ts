import type { Feature } from '../feature'

export const KNOWLEDGE = {
  'knowledge.office_norms': {
    flags: ['office-standards'],
    uses: ['norm_dialog_settled', 'norm_unlisted', 'norm_relisted', 'norm_recognized_at_upload', 'office_norm_cited'],
    visits: ['/app/base-knowledge'],
    clicks: ['norm-dialog-confirm'],
    operations: [
      'base-knowledge-work-list', 'project-norm-list', 'project-norm-place', 'base-knowledge-list', 'base-knowledge-get',
      'base-knowledge-propose', 'base-knowledge-upload', 'base-knowledge-edition-add', 'base-knowledge-recognize',
      'base-knowledge-settle', 'base-knowledge-unlist', 'base-knowledge-folder-list', 'base-knowledge-folder-create',
      'base-knowledge-bulk', 'base-knowledge-confirm', 'base-knowledge-update', 'base-knowledge-licence-set',
      'base-knowledge-check-record', 'base-knowledge-remove', 'organization-countries-get', 'base-knowledge-report',
    ],
    proof: 'ui/features/base-knowledge/components/base-knowledge-workspace.spec.tsx',
  },
  'knowledge.law': {
    opens: '/app/projects/[id]/chat',
    visits: ['/app/projects/[id]/knowledge'],
    agentTools: ['law_lookup'],
    operations: [
      'base-knowledge-edition-as-of', 'classification-evaluate', 'citation-format', 'citation-style-get', 'passage-check',
      'coverage-get', 'knowledge-base-get', 'norm-list', 'knowledge-document-get',
    ],
    proof: 'ui/features/knowledge/components/ris-document-dialog.spec.tsx',
  },
  'knowledge.web': {
    flags: ['web-search'],
    opens: '/app/projects/[id]/chat',
    agentTools: ['tavily_search', 'web_search', 'web_search_tool', 'read_web_page'],
    operations: ['organization-web-search-set'],
    proof: 'app/api/organization/web-search/route.spec.ts',
  },
} as const satisfies Record<`knowledge.${string}`, Feature>
