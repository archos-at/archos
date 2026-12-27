import type { platformSkillOperations } from '../catalog/platform-skills'
import { PLATFORM_PUBLIC, type PlatformExposure } from './platform'

type PlatformSkillOperationName = (typeof platformSkillOperations)[number]['name']

export const PLATFORM_SKILL_EXPOSURE = {
  'platform-skill-create': PLATFORM_PUBLIC,
  'platform-skill-delete': PLATFORM_PUBLIC,
  'platform-skill-export': PLATFORM_PUBLIC,
  'platform-skill-files-put': PLATFORM_PUBLIC,
  'platform-skill-get': PLATFORM_PUBLIC,
  'platform-skill-import': PLATFORM_PUBLIC,
  'platform-skill-list': PLATFORM_PUBLIC,
  'platform-skill-update': PLATFORM_PUBLIC,
} as const satisfies Record<PlatformSkillOperationName, PlatformExposure>
