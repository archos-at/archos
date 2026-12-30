import type { NextConfig } from 'next'
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants'
import { AVATAR_IMAGE_PATTERNS } from './bff/images/avatar-hosts'
import { LOCAL_IMAGE_PATTERNS } from './bff/images/optimizable'
import { ANY_VIEW_LIBRARY_VERSION, APP_PAGE_POLICY, HTML_VIEW_ROUTES, VIEW_LIBRARIES_ROUTE } from './bff/html-views/routes'
import { requestBodyLimitBytes } from './shared/config/request-body-limit'

function workspaceShellPreview(env: NodeJS.ProcessEnv): boolean {
  return env.NODE_ENV === 'development' && env.WORKSPACE_SHELL_PREVIEW === '1'
}

const requestBodyLimitMB = Math.ceil(requestBodyLimitBytes(process.env) / (1024 * 1024))

export const nextConfig: NextConfig = {
  reactStrictMode: true,

  deploymentId: process.env.GIT_SHA?.trim() || undefined,

  agentRules: false,

  allowedDevOrigins: ['127.0.0.1'],

  async redirects() {
    return [
      { source: '/app/archiv', destination: '/app/office-shelf', permanent: true },
      { source: '/app/archiv/:path*', destination: '/app/office-shelf/:path*', permanent: true },
      { source: '/app/projects/:id', destination: '/app/projects/:id/chat', permanent: false },
      { source: '/app/projects/:id/history', destination: '/app/projects/:id/chat', permanent: false },
      { source: '/app/projects/:id/research', destination: '/app/projects/:id/chat', permanent: false },
      { source: '/app/projects/:id/jobs', destination: '/app/projects/:id/automation?tab=tasks', permanent: false },
      { source: '/app/projects/:id/model', destination: '/app/projects/:id/files', permanent: false },
      { source: '/app/projects/:id/referenzen', destination: '/app/projects/:id/settings/references', permanent: false },
      { source: '/app/projects/:id/skills', destination: '/app/projects/:id/settings/skills', permanent: false },
      { source: '/app/projects/:id/files/open-points', destination: '/app/projects/:id/open-points', permanent: true },
      { source: '/app/platform/norms', destination: '/app/platform/countries', permanent: true },
      { source: '/app/platform/knowledge', destination: '/app/platform/maintenance', permanent: true },
    ]
  },

  skipTrailingSlashRedirect: true,

  cacheComponents: true,
  partialPrefetching: true,
  typescript: {
    ignoreBuildErrors: true,
  },

  images: {
    remotePatterns: AVATAR_IMAGE_PATTERNS.map((pattern) => ({ ...pattern })),

    localPatterns: LOCAL_IMAGE_PATTERNS.map((pattern) => ({ ...pattern })),

    maximumDiskCacheSize: 0,

    minimumCacheTTL: 300,
  },

  serverExternalPackages: ['exceljs', 'ws', 'undici', '@hatchet-dev/typescript-sdk', 'pdfjs-dist', '@ifc-lite/geometry', '@ifc-lite/wasm'],

  experimental: {
    instantInsights: { validationLevel: 'manual-warning' },
    agentUpgrade: false,
    imgOptSafeMode: true,
    requestInsights: true,
    useOffline: true,
    turbopackSeedCacheFromWorktree: true,
    serverActions: {
      bodySizeLimit: `${requestBodyLimitMB}mb`,
    },
    proxyClientMaxBodySize: `${requestBodyLimitMB}mb`,
  },

  turbopack: {
    // A key with a slash in it matches nothing on a .ts file, so the path is a condition (Next.js 16.5.3).
    rules: {
      '*.ts': {
        condition: { all: ['browser', { path: /^i18n\/namespaces\/[a-z-]+\.ts$/ }] },
        loaders: ['./scripts/active-locale-loader.cjs'],
        type: 'typescript',
      },
    },
    resolveAlias: {
      'laz-perf': './bff/bim/laz-perf-stub.ts',
      'laz-perf/lib/web/laz-perf.wasm?url': './bff/bim/laz-perf-stub.ts',
      'laz-perf/lib/web/laz-perf.wasm': './bff/bim/laz-perf-stub.ts',
    },
  },

  async rewrites() {
    return {
      beforeFiles: workspaceShellPreview(process.env)
        ? [
            { source: '/app', destination: '/dev/workspace' },
            { source: '/app/:path*', destination: '/dev/workspace/:path*' },
          ]
        : [],
      afterFiles: [
        { source: '/api/archiv/:path*', destination: '/api/office-shelf/:path*' },
        { source: '/g/:token', destination: '/api/guest/enter/:token' },
        ANY_VIEW_LIBRARY_VERSION,
      ],
      fallback: [],
    }
  },

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(self), geolocation=()' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        ],
      },
      {
        source: '/:path((?!api/|_next/|dev/html-views/frame|view-libs/).*)',
        headers: [{ key: 'Content-Security-Policy', value: APP_PAGE_POLICY }],
      },
      {
        source: '/sw.js',
        headers: [
          { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
          { key: 'Content-Type', value: 'text/javascript; charset=utf-8' },
          { key: 'Service-Worker-Allowed', value: '/' },
        ],
      },
      {
        source: '/api/knowledge-base/documents/:path*',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
      {
        source: '/api/platform/knowledge/documents/:fileName',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
      {
        source: '/g/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'no-referrer' }],
      },
      {
        source: '/api/documents/:id/file',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
      {
        source: '/api/documents/zip/download',
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Content-Security-Policy', value: "frame-ancestors 'self'" },
        ],
      },
      {
        source: VIEW_LIBRARIES_ROUTE,
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
          { key: 'Cross-Origin-Resource-Policy', value: 'cross-origin' },
        ],
      },
      ...HTML_VIEW_ROUTES.map((source) => ({
        source,
        headers: [
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      })),
    ]
  },
}

export const withSourceMaps = (
  config: NextConfig,
  env: Readonly<Record<string, string | undefined>> = process.env
): NextConfig =>
  env.EMIT_SOURCE_MAPS?.trim() === '1'
    ? {
        ...config,
        productionBrowserSourceMaps: true,
        experimental: { ...config.experimental, serverSourceMaps: true },
      }
    : config

const NEXT_DEV_AUTHKIT_PLACEHOLDERS = {
  WORKOS_CLIENT_ID: 'client_next_dev',
  WORKOS_API_KEY: 'sk_test_next_dev',
  WORKOS_COOKIE_PASSWORD: 'next-dev-placeholder-cookie-password-0123456789',
} as const

export function withNextDevAuthKit(env: Record<string, string | undefined>): void {
  if (env.WORKOS_CLIENT_ID?.trim() || env.REQUIRE_AUTH?.toLowerCase() === 'true') return
  const callback = `http://localhost:${env.PORT?.trim() || '3000'}/api/auth/callback`
  Object.assign(env, NEXT_DEV_AUTHKIT_PLACEHOLDERS, {
    NEXT_PUBLIC_WORKOS_REDIRECT_URI: env.NEXT_PUBLIC_WORKOS_REDIRECT_URI?.trim() || callback,
    WORKOS_REDIRECT_URI: env.WORKOS_REDIRECT_URI?.trim() || callback,
  })
}

export default function config(phase: string): NextConfig {
  if (phase === PHASE_DEVELOPMENT_SERVER) withNextDevAuthKit(process.env)
  return withSourceMaps(nextConfig)
}
