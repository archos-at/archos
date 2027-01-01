import type { APIRoute } from 'astro';
import { blogEntries } from '../lib/blog-sitemap';
import { formerDomains } from '../lib/identity';
import { movedPaths } from '../lib/moved-addresses';
import { BLOG_CACHE_CONTROL, getBlogPosts } from '../lib/posts';

export const prerender = false;

/** The addresses on our former domains, so a search engine visits each and finds its redirect. Submitted by hand in Search Console, never named in robots.txt. */
export const GET: APIRoute = async () => {
  const blog = blogEntries({ de: await getBlogPosts('de'), en: await getBlogPosts('en') }).map(({ path }) => path);
  const urls = formerDomains.flatMap((domain) => movedPaths(blog).map((path) => `<url><loc>https://${domain}${path}</loc></url>`));
  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.join('')}</urlset>\n`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': BLOG_CACHE_CONTROL } });
};
