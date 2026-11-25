/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Maps layer names / feature categories (GIS attributes or CAD layer names)
 * to an urban semantic class. Unknown names stay 'other' – they are NEVER
 * silently treated as buildings.
 */

export type LayerSemantic =
  | 'building'
  | 'road'
  | 'parcel'
  | 'block'
  | 'facility'
  | 'green'
  | 'water'
  | 'aoi'
  | 'text'
  | 'other';

const RULES: Array<{ cls: LayerSemantic; re: RegExp }> = [
  { cls: 'aoi', re: /(perim|périm|perimetre|périmètre|boundary|limite[_ -]?etude|aoi|zone[_ -]?etude|study[_ -]?area)/i },
  { cls: 'building', re: /(build|bati|bâti|batiment|bâtiment|construction|habitat|immeuble|maison|^bat$|^bat[_ -]|bldg|مبان|بناي)/i },
  { cls: 'road', re: /(road|route|voie|voirie|rue|street|chaussee|chaussée|axe|highway|trottoir|sidewalk|طريق|شارع)/i },
  { cls: 'parcel', re: /(parcel|parcelle|lot\b|lots|cadastr|propriet|قطع)/i },
  { cls: 'block', re: /(block|ilot|îlot|islet)/i },
  { cls: 'facility', re: /(equip|équip|facility|ecole|école|school|sante|santé|health|mosq|mosqu|admin|market|marche|marché|تجهيز|مدرس)/i },
  { cls: 'green', re: /(green|vert|park|parc|jardin|garden|espace[_ -]?vert|vegetation|végétation|arbre|tree|حديق|خضراء)/i },
  { cls: 'water', re: /(water|eau|hydro|oued|river|riviere|rivière|lac|lake|bassin|canal|مياه|واد)/i },
  { cls: 'text', re: /(text|texte|label|annot|cote|dim)/i },
];

export function classifyLayerName(...names: Array<string | null | undefined>): LayerSemantic {
  for (const raw of names) {
    const n = String(raw || '').trim();
    if (!n) continue;
    for (const r of RULES) if (r.re.test(n)) return r.cls;
  }
  return 'other';
}

/** Facility sub-category used by EPIC accessibility indicators. */
export function facilityCategoryOf(...names: Array<string | null | undefined>): 'education' | 'health' | string {
  const n = names.map((x) => String(x || '')).join(' ').toLowerCase();
  if (/(ecole|école|school|lycee|lycée|cem|college|collège|educ|مدرس)/.test(n)) return 'education';
  if (/(sante|santé|health|clinic|clinique|hopital|hôpital|polyclin|صح)/.test(n)) return 'health';
  return `amenity:${n.trim() || 'public'}`;
}
