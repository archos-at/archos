import { redirect } from 'next/navigation'
import { setupSheetTarget } from '@/features/project-intake/lib/setup-address'

interface SetupPageProps {
  params: Promise<{ id: string }>
  searchParams: Promise<{ step?: string | string[]; drop?: string | string[] }>
}

export default async function SetupPage({ params, searchParams }: SetupPageProps): Promise<never> {
  const { id } = await params
  const { step, drop } = await searchParams
  redirect(setupSheetTarget(id, step, drop))
}
