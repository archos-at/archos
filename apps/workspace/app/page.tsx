import { redirect } from 'next/navigation'
import { isAuthRequired } from '@/lib/auth/auth-required'
import { getUserSession } from '@/lib/auth/session'
import { runWithTenantSlot } from '@/lib/db/tenant-context'

const SIGN_IN_ROUTE = '/api/auth/signin'

/** The proxy has already led a signed-out visitor away; a redirect from here is streamed and must stay on this origin. */
export default async function HomePage(): Promise<never> {
  return runWithTenantSlot(async () => {
    if (isAuthRequired() && !(await getUserSession())) redirect(SIGN_IN_ROUTE)
    redirect('/app')
  })
}
