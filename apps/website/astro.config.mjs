import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'astro/config'
import mdx from '@astrojs/mdx'
import node from '@astrojs/node'
import sitemap from '@astrojs/sitemap'
import { redirects } from './redirects.mjs'
import { siteUrl } from './src/lib/site-url.mjs'
import { serializeSitemapItem, sitemapFilter } from './sitemap.mjs'

const identity = JSON.parse(
  readFileSync(fileURLToPath(new URL('./src/styles/brand/identity.json', import.meta.url)), 'utf8'),
)

/** Resizing pictures at request time takes the pod's whole memory; the build makes every size. */
const noImageEndpoint = {
  name: 'no-image-endpoint',
  hooks: {
    'astro:config:setup': ({ command, updateConfig }) => {
      if (command === 'build') updateConfig({ image: { endpoint: { entrypoint: './src/no-image-endpoint.ts' } } })
    },
  },
}

export default defineConfig({
  site: siteUrl({
    stackFile: fileURLToPath(new URL('../../deploy/pulumi/Pulumi.prod.yaml', import.meta.url)),
    brandDomain: identity.domain,
  }),
  i18n: {
    locales: ['de', 'en'],
    defaultLocale: 'de',
    routing: { prefixDefaultLocale: false },
  },
  adapter: node({ mode: 'standalone' }),
  redirects,
  integrations: [
    noImageEndpoint,
    mdx(),
    sitemap({
      i18n: { defaultLocale: 'de', locales: { de: 'de', en: 'en' } },
      filter: sitemapFilter,
      serialize: serializeSitemapItem,
    }),
  ],
  vite: {
    build: { assetsInlineLimit: 0 },
  },
})
