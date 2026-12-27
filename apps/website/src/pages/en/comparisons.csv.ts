import type { APIRoute } from 'astro';
import { comparisonCsv } from '../../lib/comparison-data';
import identity from '../../lib/identity';

export const GET: APIRoute = ({ site }) =>
  new Response(comparisonCsv('en', site ?? new URL(`https://${identity.domain}`)), { headers: { 'Content-Type': 'text/csv; charset=utf-8' } });
