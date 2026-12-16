import type { Exposure } from './exposure.config'
import { OFFERED, externalOnly } from './exposure-presets'

export const BASE_KNOWLEDGE_EXPOSURE = {
  'base-knowledge-change#bulk': OFFERED,
  'base-knowledge-change#check': OFFERED,
  'document-upload#edition': OFFERED,
  'base-knowledge-change#folder-create': OFFERED,
  'base-knowledge-get#folders': OFFERED,
  'knowledge-get#edition-as-of': OFFERED,
  'base-knowledge-decide#confirm': externalOnly(
    'which documents the office relies on in its answers is the person’s decision; the agent proposes, the person confirms',
  ),
  'base-knowledge-get#one': OFFERED,
  'base-knowledge-decide#licence': externalOnly(
    'whether a licensed copy’s text may reach a model is the office’s statement about its own licence; only the person makes it',
  ),
  'base-knowledge-get#list': OFFERED,
  'base-knowledge-change#propose': OFFERED,
  'norm-sort#recognize': OFFERED,
  'norm-sort#settle': externalOnly(
    'which documents the office relies on in its answers is the person’s decision; the agent proposes, the person confirms',
  ),
  'base-knowledge-change#unlist': OFFERED,
  'base-knowledge-change#remove': OFFERED,
  'base-knowledge-change#update': OFFERED,
  'document-upload#base-knowledge': OFFERED,
  'project-check#classification': OFFERED,
  'organization-get#countries': OFFERED,
  'knowledge-get#coverage': OFFERED,
  'project-get#base': OFFERED,
  'base-knowledge-get#project-norms': OFFERED,
  'norm-sort#place-project': OFFERED,
  'base-knowledge-decide#report': OFFERED,
  'project-update#base-confirm': externalOnly(
    'which base a project’s answers rest on is the person’s confirmation; the agent shows the base, the person confirms it',
  ),
} as const satisfies Record<string, Exposure>
