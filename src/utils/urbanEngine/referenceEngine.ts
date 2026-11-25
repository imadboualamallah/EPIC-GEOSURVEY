/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  StandardNormEntry,
  NormSourceId,
  AuditLogEntry,
} from '../../types/index.ts';
import {
  CNERU_DEFAULT_TOL,
  CNERU_CITY_CLASSES,
  URBAN_EQUIPMENT_NORMS,
} from '../../data/urbanStandardsDZ.ts';

export const CURRENT_REFERENTIEL_VERSION = 'v1.0-CNERU1995-Msila2020';

/**
 * Génère le catalogue structuré du Référentiel exclusivement à partir des 3 documents officiels :
 *  - PDF 1 : Cours معايير التجهيزات (Université de M'sila 2020/2021)
 *  - PDF 2 : ملخص معايير برمجة التجهيزات - الشبكة النظرية 1995 (CNERU)
 *  - PDF 3 : Grille Théorique des Équipements (CNERU / MATU)
 *
 * Tout paramètre absent de ces documents (ex: ratios de stationnement, COS/CES réglementaire)
 * est explicitement déclaré à `null` (`Non défini`) afin de ne jamais inventer de norme.
 */
export function buildOfficialStandardsCatalog(preferredSource: NormSourceId = 'cneru_1995'): StandardNormEntry[] {
  const entries: StandardNormEntry[] = [];

  // 1. Paramètres démographiques & résidentiels CNERU
  entries.push({
    id: 'std_tol_cneru',
    code: 'DEM-TOL-1995',
    name: 'Taux d’Occupation par Logement (T.O.L moyen national)',
    nameAr: 'معامل شغل المسكن المرجعي (TOL)',
    category: 'Démographie & Habitat',
    value: CNERU_DEFAULT_TOL,
    unit: 'habitants/logement',
    formula: 'Logements = Population / TOL',
    source_document: 'CNERU 1995 - Grille Théorique des Équipements',
    source_page: 'PDF 3 p.6',
    source_article: 'Paramètre général national',
    source_table: 'Tableau des strates urbaines',
    applicability: 'Ensemble du territoire national (ajustable selon recensement local RGPH)',
    version: CURRENT_REFERENTIEL_VERSION,
    effective_date: '1995-01-01',
    origin: 'norme_officielle',
    active: true,
    notes: 'Valeur de référence CNERU 1995 = 7.35 hab/logt. Le RGPH récent ou PDAU local peut justifier une valeur utilisateur (ex: 5.0).',
  });

  // 2. Ratios fonciers par catégorie de ville (CNERU)
  for (const cls of CNERU_CITY_CLASSES) {
    if (cls.habitatM2PerHab !== undefined) {
      entries.push({
        id: `std_hab_${cls.id}`,
        code: `FON-HAB-${cls.id.toUpperCase()}`,
        name: `Surface habitat par habitant (${cls.labelFr})`,
        nameAr: `حصة السكن للفرد (${cls.labelAr})`,
        category: 'Foncier & Habitat',
        value: cls.habitatM2PerHab,
        unit: 'm²/habitant',
        formula: 'Surface habitat = Population × Ratio habitat',
        source_document: 'CNERU 1995 - Résumé & Grille Théorique',
        source_page: 'PDF 2 p.2 / PDF 3 p.6',
        source_article: 'Bilan surfacique par catégorie de ville',
        source_table: 'جدول أصناف المدن حسب المؤشرات المساحية',
        applicability: cls.labelFr,
        version: CURRENT_REFERENTIEL_VERSION,
        effective_date: '1995-01-01',
        origin: 'norme_officielle',
        active: true,
      });
    }
    if (cls.greenSpaceM2PerHab !== undefined) {
      entries.push({
        id: `std_ev_${cls.id}`,
        code: `EV-CNERU-${cls.id.toUpperCase()}`,
        name: `Espaces verts par habitant (${cls.labelFr})`,
        nameAr: `حصة المساحات الخضراء للفرد (${cls.labelAr})`,
        category: 'Espaces verts',
        value: cls.greenSpaceM2PerHab,
        unit: 'm²/habitant',
        formula: 'Surface espaces verts = Population × Ratio vert',
        source_document: 'CNERU 1995 - Résumé & Grille Théorique',
        source_page: 'PDF 2 p.2',
        source_article: 'Indicateurs surfaciques',
        source_table: 'جدول أصناف المدن حسب المؤشرات المساحية',
        applicability: cls.labelFr,
        version: CURRENT_REFERENTIEL_VERSION,
        effective_date: '1995-01-01',
        origin: 'norme_officielle',
        active: true,
      });
    }
    if (cls.equipmentM2PerHab !== undefined) {
      entries.push({
        id: `std_eqglobal_${cls.id}`,
        code: `EQ-GLOB-${cls.id.toUpperCase()}`,
        name: `Ratio global équipements publics (${cls.labelFr})`,
        nameAr: `المعدل الإجمالي للتجهيزات للفرد (${cls.labelAr})`,
        category: 'Équipements publics',
        value: cls.equipmentM2PerHab,
        unit: 'm²/habitant',
        formula: 'Surface globale théorique équipements = Population × Ratio global',
        source_document: 'CNERU 1995 - Grille Théorique',
        source_page: 'PDF 3 p.6',
        source_article: 'Synthèse par catégorie',
        source_table: 'Ratios globaux par strate',
        applicability: cls.labelFr,
        version: CURRENT_REFERENTIEL_VERSION,
        effective_date: '1995-01-01',
        origin: 'norme_officielle',
        active: true,
      });
    }
  }

  // 3. Infrastructure & Espaces verts Msila
  entries.push({
    id: 'std_infra_cneru',
    code: 'VRD-INFRA-CNERU',
    name: 'Surface infrastructures et voirie (villes >= 400 logts)',
    nameAr: 'حصة الهياكل التحتية والطرقات (CNERU)',
    category: 'Voirie & Infrastructures',
    value: 3.5,
    unit: 'm²/habitant',
    formula: 'Surface infrastructures = Population × 3.5 (ou 5–35 m²/logt additionnel au-delà de 400 logts)',
    source_document: 'CNERU 1995 - Grille Théorique',
    source_page: 'PDF 2 p.2 / PDF 3 p.73',
    source_article: 'Voirie & Infrastructures',
    source_table: 'Tableau des indicateurs surfaciques',
    applicability: 'Zones urbaines >= 400 logements (en dessous : inclus dans desserte)',
    version: CURRENT_REFERENTIEL_VERSION,
    effective_date: '1995-01-01',
    origin: 'norme_officielle',
    active: true,
  });

  entries.push({
    id: 'std_ev_msila',
    code: 'EV-MSILA-2020',
    name: 'Espaces verts cumulés (6.8 U.V + 4 Quartier + 10 Parcs)',
    nameAr: 'حصة المساحات الخضراء التفصيلية (مقرر المسيلة)',
    category: 'Espaces verts',
    value: 20.8,
    unit: 'm²/habitant',
    formula: 'Surface verte = Population × (6.8 + 4 + 10)',
    source_document: "Cours معايير التجهيزات - Institut GTU M'sila (Prof. Deraf El Abidi)",
    source_page: 'PDF 1 p.7',
    source_article: 'جدول برمجة المساحات الخضراء ومساحات اللعب',
    source_table: 'Tableau espaces verts',
    applicability: 'Unité de voisinage (6.8), Quartier (4), Ville/Périphérie (10)',
    version: CURRENT_REFERENTIEL_VERSION,
    effective_date: '2020-09-01',
    origin: 'norme_officielle',
    active: true,
  });

  // 4. All equipments from URBAN_EQUIPMENT_NORMS
  for (const eq of URBAN_EQUIPMENT_NORMS) {
    const activeVar =
      preferredSource === 'msila_2020' && eq.alternativeVariant ? eq.alternativeVariant : eq;
    const numericVal =
      activeVar.populationServedMax ??
      activeVar.populationServedMin ??
      activeVar.thresholdHab ??
      activeVar.ratioM2PerHab ??
      null;
    const unitStr = activeVar.ratioM2PerHab && !activeVar.populationServedMin
      ? 'm²/habitant'
      : activeVar.unitSurfaceM2
      ? 'hab/unité'
      : 'Non défini';

    entries.push({
      id: `std_${eq.id}`,
      code: eq.code,
      name: eq.nameFr,
      nameAr: eq.nameAr,
      category: eq.sector,
      value: numericVal ?? null,
      unit: unitStr,
      formula: activeVar.roundingExplanationFr,
      source_document:
        activeVar.sourceDoc === 'msila_2020'
          ? "Cours معايير التجهيزات - Université de M'sila"
          : 'CNERU 1995 - Grille Théorique des Équipements',
      source_page: activeVar.sourceCitation,
      source_article: activeVar.spatialUnitLevel,
      source_table: eq.code,
      applicability: eq.targetGroupFr,
      version: CURRENT_REFERENTIEL_VERSION,
      effective_date: activeVar.sourceDoc === 'msila_2020' ? '2020-09-01' : '1995-01-01',
      origin: 'norme_officielle',
      active: true,
      notes: activeVar.conditionsFr || activeVar.roundingExplanationAr,
    });
  }

  // 5. Explicitly declared "Non défini" standards where absent from the 3 Algerian PDFs
  entries.push(
    {
      id: 'std_cos_reglementaire',
      code: 'REG-COS-POS',
      name: 'Coefficient d’Occupation du Sol (C.O.S maximal autorisé)',
      nameAr: 'معامل شغل الأراضي الأقصى (COS)',
      category: 'Réglementation POS/PDAU',
      value: null, // Explicitly Non défini in uploaded 3 equipment grille PDFs
      unit: 'ratio',
      formula: 'SHON max = Surface constructible × COS',
      source_document: 'Non défini dans les 3 documents de référence',
      source_page: 'Non défini',
      source_article: 'À renseigner selon cahier des charges POS/PDAU local',
      source_table: 'Règlement du POS',
      applicability: 'Par zone homogène du POS',
      version: CURRENT_REFERENTIEL_VERSION,
      effective_date: '1995-01-01',
      origin: 'hypothese',
      active: true,
      notes: 'Non présent dans les documents CNERU 1995 / Msila fournis. Doit être saisi par l’urbaniste selon le règlement du POS.',
    },
    {
      id: 'std_ces_reglementaire',
      code: 'REG-CES-POS',
      name: 'Coefficient d’Emprise au Sol (C.E.S maximal autorisé)',
      nameAr: 'معامل شغل السطح الأقصى (CES)',
      category: 'Réglementation POS/PDAU',
      value: null,
      unit: 'ratio',
      formula: 'Emprise bâtie max = Surface constructible × CES',
      source_document: 'Non défini dans les 3 documents de référence',
      source_page: 'Non défini',
      source_article: 'À renseigner selon cahier des charges POS/PDAU local',
      source_table: 'Règlement du POS',
      applicability: 'Par zone homogène du POS',
      version: CURRENT_REFERENTIEL_VERSION,
      effective_date: '1995-01-01',
      origin: 'hypothese',
      active: true,
      notes: 'Non présent dans les 3 PDFs fournis. Ne jamais inventer par défaut.',
    },
    {
      id: 'std_parking_logement',
      code: 'STAT-LOG-POS',
      name: 'Ratio de stationnement par logement',
      nameAr: 'معيار مواقف السيارات لكل مسكن',
      category: 'Stationnement',
      value: null,
      unit: 'places/logement',
      formula: 'Places nécessaires = Nombre de logements × Ratio stationnement',
      source_document: 'Non défini dans les 3 documents de référence',
      source_page: 'Non défini',
      source_article: 'À définir par hypothèse projet ou PDAU',
      source_table: 'Non défini',
      applicability: 'Zones résidentielles',
      version: CURRENT_REFERENTIEL_VERSION,
      effective_date: '1995-01-01',
      origin: 'hypothese',
      active: true,
      notes: 'Les 3 documents concernent la grille des équipements publics et ne fixent pas de ratio places/logement.',
    },
    {
      id: 'std_parking_equipement',
      code: 'STAT-EQP-POS',
      name: 'Ratio de stationnement pour équipements et commerces',
      nameAr: 'معيار مواقف السيارات للتجهيزات والتجارة',
      category: 'Stationnement',
      value: null,
      unit: 'places/100m²',
      formula: 'Places nécessaires = (Surface / 100) × Ratio',
      source_document: 'Non défini dans les 3 documents de référence',
      source_page: 'Non défini',
      source_article: 'À définir par hypothèse projet',
      source_table: 'Non défini',
      applicability: 'Équipements publics et commerces',
      version: CURRENT_REFERENTIEL_VERSION,
      effective_date: '1995-01-01',
      origin: 'hypothese',
      active: true,
      notes: 'À saisir manuellement avec mention de la source externe ou hypothèse bureau d’études.',
    }
  );

  return entries;
}

/**
 * Fusionne le référentiel officiel avec les normes personnalisées/modifiées stockées en base.
 */
export function mergeReferentiel(
  official: StandardNormEntry[],
  customOverrides: StandardNormEntry[]
): StandardNormEntry[] {
  const map = new Map<string, StandardNormEntry>();
  for (const item of official) {
    map.set(item.id, item);
  }
  for (const custom of customOverrides) {
    map.set(custom.id, custom);
  }
  return Array.from(map.values());
}

export function getNormValueById(
  norms: StandardNormEntry[],
  id: string
): { value: number | null; entry: StandardNormEntry | undefined } {
  const found = norms.find((n) => n.id === id && n.active);
  return { value: found ? found.value : null, entry: found };
}

export function createAuditLogEntry(params: {
  studyId?: string;
  action: string;
  parameter: string;
  oldValue: string;
  newValue: string;
  reason: string;
  source: string;
}): AuditLogEntry {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    studyId: params.studyId,
    date: new Date().toISOString(),
    action: params.action,
    parameter: params.parameter,
    oldValue: params.oldValue,
    newValue: params.newValue,
    reason: params.reason,
    source: params.source,
  };
}
