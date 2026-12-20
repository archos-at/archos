import { redirect } from 'next/navigation'
import { setupSheetTarget } from '@/components/shell/setup-address'
import { isNewProjectDropKey } from '@/features/documents/lib/dropped-file-handover'

interface SetupPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ step?: string | string[]; drop?: string | string[] }>
}

export default async function SetupPage({ params, searchParams }: SetupPageProps): Promise<never> {
  const { id } = await params
  const { step, drop } = await searchParams
  redirect(setupSheetTarget(id, step, isNewProjectDropKey(drop) ? drop : null))
}
