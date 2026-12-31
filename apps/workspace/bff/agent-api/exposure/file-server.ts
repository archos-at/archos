import type { Exposure } from '../exposure.config'
import { OFFERED, SENSITIVE } from '../exposure-presets'

export const FILE_SERVER_EXPOSURE = {
  'document-upload#server': OFFERED,
  'document-upload#to-server': OFFERED,
  'document-get#server-file': OFFERED,
  'document-find#on-server': OFFERED,
  'folder-list#server-linked': OFFERED,
  'folder-list#server-choices': OFFERED,
  'folder-list#server-copies': OFFERED,
  'folder-change#server-link': SENSITIVE,
  'folder-change#server-unlink': SENSITIVE,
  'organization-get#file-servers': OFFERED,
  'organization-change#file-server-end': SENSITIVE,
  'organization-change#file-server-link-end': SENSITIVE,
  'assignment-change#ask-server-folder': OFFERED,
} as const satisfies Record<string, Exposure>
