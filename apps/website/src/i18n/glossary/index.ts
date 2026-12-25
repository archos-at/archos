import gebaeudeklasse from './gebaeudeklasse';
import fluchtniveau from './fluchtniveau';
import oberirdischesGeschoss from './oberirdisches-geschoss';
import reihenhaus from './reihenhaus';
import brandabschnitt from './brandabschnitt';
import fluchtweg from './fluchtweg';
import aufenthaltsraum from './aufenthaltsraum';
import belichtungsflaeche from './belichtungsflaeche';
import raumhoehe from './raumhoehe';
import rohbaulichte from './rohbaulichte';
import stiege from './stiege';
import absturzsicherung from './absturzsicherung';
import barrierefreiheit from './barrierefreiheit';
import waermeschutz from './waermeschutz';
import oibRichtlinien from './oib-richtlinien';
import ris from './ris';
import einreichplan from './einreichplan';
import bebauungsplan from './bebauungsplan';
import bauklasse from './bauklasse';
import geschossflaechenzahl from './geschossflaechenzahl';
import abstandsflaechen from './abstandsflaechen';
import flugdach from './flugdach';
import bruttoGrundflaeche from './brutto-grundflaeche';
import type { GlossarySlug } from '../knowledge-paths';
import type { KnowledgeEntry } from '../../lib/knowledge';

const glossary: Record<GlossarySlug, KnowledgeEntry> = {
  gebaeudeklasse,
  fluchtniveau,
  'oberirdisches-geschoss': oberirdischesGeschoss,
  reihenhaus,
  brandabschnitt,
  fluchtweg,
  aufenthaltsraum,
  belichtungsflaeche,
  raumhoehe,
  rohbaulichte,
  stiege,
  absturzsicherung,
  barrierefreiheit,
  waermeschutz,
  'oib-richtlinien': oibRichtlinien,
  ris,
  einreichplan,
  bebauungsplan,
  bauklasse,
  geschossflaechenzahl,
  abstandsflaechen,
  flugdach,
  'brutto-grundflaeche': bruttoGrundflaeche,
};

export default glossary;
