import type { APIRoute } from 'astro';
import { comparisonMarkdown } from '../../lib/comparison-data';
import identity from '../../lib/identity';

export const GET: APIRoute = ({ site }) =>
  new Response(comparisonMarkdown('en', site ?? new URL(`https://${identity.domain}`)), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
