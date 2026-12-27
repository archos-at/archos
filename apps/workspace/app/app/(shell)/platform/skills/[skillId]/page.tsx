import type { JSX } from 'react'
import { PlatformSkillPage } from '../platform-skill-page'

export default async function PlatformSkillRoute({
  params,
}: {
  params: Promise<{ skillId: string }>
}): Promise<JSX.Element> {
  const { skillId } = await params
  return <PlatformSkillPage skillId={skillId} />
}
