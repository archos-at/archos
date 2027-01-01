'use client'

import { RouteErrorScreen, type RouteErrorProps } from '@/app/route-error-screen'

export default function ShellRouteError(props: RouteErrorProps) {
  return <RouteErrorScreen {...props} inShell />
}
