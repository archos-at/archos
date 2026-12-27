import wien from './wien';
import niederoesterreich from './niederoesterreich';
import oberoesterreich from './oberoesterreich';
import steiermark from './steiermark';
import kaernten from './kaernten';
import salzburg from './salzburg';
import tirol from './tirol';
import vorarlberg from './vorarlberg';
import burgenland from './burgenland';
import type { StateSlug } from '../knowledge-paths';
import type { KnowledgeEntry } from '../../lib/knowledge';

const states: Record<StateSlug, KnowledgeEntry> = {
  wien,
  niederoesterreich,
  oberoesterreich,
  steiermark,
  kaernten,
  salzburg,
  tirol,
  vorarlberg,
  burgenland,
};

export default states;
