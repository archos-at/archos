#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ENDPOINT = 'https://api.indexnow.org/indexnow'
const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url))
const { domain } = JSON.parse(readFileSync(new URL('../src/styles/brand/identity.json', import.meta.url), 'utf8'))
const site = `https://${domain}`

const keyFile = readdirSync(PUBLIC).find((name) => /^[0-9a-f]{32}\.txt$/.test(name))
if (!keyFile) throw new Error('public/ holds no IndexNow key file')
const key = readFileSync(PUBLIC + keyFile, 'utf8').trim()

async function read(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} answers ${response.status}`)
  return response.text()
}

const locations = (xml) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1])

const maps = [...locations(await read(`${site}/sitemap-index.xml`)), `${site}/sitemap-blog.xml`]
const urlList = [...new Set((await Promise.all(maps.map(read))).flatMap(locations))]
console.log(urlList.join('\n'))

if (!process.argv.includes('--apply')) {
  console.log(`${urlList.length} addresses. Send them to IndexNow with --apply.`)
} else {
  if ((await read(`${site}/${keyFile}`)).trim() !== key) throw new Error('the live site does not serve this key yet: deploy first')
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: domain, key, keyLocation: `${site}/${keyFile}`, urlList }),
  })
  if (!response.ok) throw new Error(`IndexNow answers ${response.status}: ${await response.text()}`)
  console.log(`IndexNow accepted ${urlList.length} addresses`)
}
