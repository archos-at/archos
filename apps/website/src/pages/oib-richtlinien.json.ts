import type { APIRoute } from 'astro';
import data from '../data/guideline-editions.json';
import copy from '../i18n/pages/guideline-editions';
import { ROUTES } from '../i18n/paths';
import identity from '../lib/identity';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const base = site ?? new URL(`https://${identity.domain}`);
  const page = new URL(ROUTES.guidelineEditions.de, base).href;
  const body = { title: copy.de.shortTitle, page, attribution: `${identity.name}, ${page}`, note: copy.de.reuse.note, ...data };
  return new Response(JSON.stringify(body, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
