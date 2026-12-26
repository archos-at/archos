import type { Feature } from '../feature'

export const KNOWLEDGE = {
  'knowledge.office_norms': {
    flags: ['office-standards'],
    uses: ['norm_dialog_settled', 'norm_unlisted', 'norm_relisted', 'norm_recognized_at_upload', 'office_norm_cited'],
    visits: ['/app/base-knowledge'],
    clicks: ['norm-dialog-confirm'],
  },
  'knowledge.law': {
    opens: '/app/projects/[id]/chat',
    visits: ['/app/projects/[id]/knowledge'],
    agentTools: ['law_lookup'],
  },
  'knowledge.web': {
    flags: ['web-search'],
    opens: '/app/projects/[id]/chat',
    agentTools: ['tavily_search', 'web_search', 'web_search_tool', 'read_web_page'],
  },
} as const satisfies Record<`knowledge.${string}`, Feature>
