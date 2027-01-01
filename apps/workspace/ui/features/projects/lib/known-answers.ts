import type { ProjectPrimitiveValue, ProjectProfile } from '@/lib/project-profile/types'

const NAME_QUESTION = 'A1'
const ADDRESS_QUESTION = 'A2_adr'

/** What the project was created with, for the questions its brief does not answer yet: nobody types it twice. */
export function answersKnownFromProject(
  projectName: string | undefined,
  profile: ProjectProfile | null
): Record<string, ProjectPrimitiveValue> {
  const address = profile?.assumptions.site_address?.value
  return {
    ...(projectName ? { [NAME_QUESTION]: projectName } : {}),
    ...(typeof address === 'string' && address ? { [ADDRESS_QUESTION]: address } : {}),
  }
}
