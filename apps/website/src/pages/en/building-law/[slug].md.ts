import type { APIRoute } from 'astro';
import { STATE_SLUGS, type StateSlug } from '../../../i18n/knowledge-paths';
import { topicMarkdownResponse } from '../../../lib/topic-markdown';

export const getStaticPaths = () => STATE_SLUGS.map((slug) => ({ params: { slug } }));

export const GET: APIRoute = ({ params, site }) => topicMarkdownResponse(`state/${params.slug as StateSlug}`, 'en', site);
