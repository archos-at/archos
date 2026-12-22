import { fileURLToPath } from 'node:url'

const workspace = JSON.parse(process.env.WORKSPACE_OFFLINE_CONFIG ?? 'null')
if (!workspace) throw new Error('WORKSPACE_OFFLINE_CONFIG names the workspace settings this app is built with; offline-link.e2e.spec.ts sets it')

const offlineAppConfig = {
  cacheComponents: workspace.cacheComponents,
  partialPrefetching: workspace.partialPrefetching,
  experimental: { useOffline: workspace.useOffline },
  turbopack: { root: fileURLToPath(new URL('../..', import.meta.url)) },
}

export default offlineAppConfig
