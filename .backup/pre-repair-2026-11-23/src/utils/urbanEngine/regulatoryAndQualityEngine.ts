/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  RegulatoryCheckItem,
  RegulatoryStatus,
  DataQualityIssue,
  UrbanStudy,
  GisLayer,
  UrbanFacilityItem,
  ProgrammingSynthesis,
} from '../../types/index.ts';
import { CNERU_DEFAULT_TOL } from '../../data/urbanStandardsDZ.ts';

/**
 * Évalue le statut d'une règle réglementaire de manière déterministe :
 *  - Conforme / Non conforme / À vérifier / Non applicable
 */
export function evaluateRegulatoryRule(
  item: Omit<RegulatoryCheckItem, 'deviation' | 'status'>
): RegulatoryCheckItem {
  if (item.requiredValue === null || item.projectValue === null) {
    return {
      ...item,
      deviation: null,
      status: 'a_verifier',
    };
  }

  const deviation = Number((item.projectValue - item.requiredValue).toFixed(2));
  let status: RegulatoryStatus = 'a_verifier';

  if (item.comparator === '>=') {
    status = item.projectValue >= item.requiredValue ? 'conforme' : 'non_conforme';
  } else if (item.comparator === '<=') {
    status = item.projectValue <= item.requiredValue ? 'conforme' : 'non_conforme';
  } else if (item.comparator === '==') {
    status = Math.abs(item.projectValue - item.requiredValue) <= 0.01 ? 'conforme' : 'non_conforme';
  } else if (item.comparator === 'range') {
    const maxV = item.requiredMax ?? item.requiredValue;
    status =
      item.projectValue >= item.requiredValue && item.projectValue <= maxV
        ? 'conforme'
        : 'non_conforme';
  }

  return {
    ...item,
    deviation,
    status,
  };
}

/**
 * Construit automatiquement le Bilan Réglementaire du projet à partir :
 *   1) des normes vérifiées (CNERU 1995 & Cours Msila),
 *   2) des règles COS / CES si renseignées par l'utilisateur (sinon "À vérifier" / "Non défini"),
 *   3) des règles personnalisées ajoutées par le bureau d'études.
 */
export function buildProjectRegulatoryBalance(params: {
  study: UrbanStudy;
  synthesis: ProgrammingSynthesis;
  cosReglementaire: number | null;
  cesReglementaire: number | null;
  surfaceBatieM2: number | null;
  customRules?: RegulatoryCheckItem[];
}): RegulatoryCheckItem[] {
  const { study, synthesis, cosReglementaire, cesReglementaire, surfaceBatieM2 } = params;
  const totalM2 = study.grossAreaHa * 10000;
  const pop = synthesis.populationReference || study.targetPopulation;
  const greenM2 = study.zoning.greenSpacesParksM2 || 0;
  const greenPerHab = pop > 0 ? Number((greenM2 / pop).toFixed(2)) : null;
  const requiredGreen = synthesis.appliedCityClass.greenSpaceM2PerHab ?? 10;

  const allocatedM2 =
    study.zoning.residentialCollectiveM2 +
    study.zoning.residentialIndividualM2 +
    study.zoning.publicFacilitiesM2 +
    study.zoning.roadsCirculationM2 +
    study.zoning.greenSpacesParksM2 +
    study.zoning.commercialActivitiesM2 +
    study.zoning.undevelopedReserveM2;

  const actualCes =
    totalM2 > 0 && surfaceBatieM2 !== null ? Number((surfaceBatieM2 / totalM2).toFixed(3)) : null;

  const equipM2 = study.zoning.publicFacilitiesM2 || 0;
  const equipPerHab = pop > 0 ? Number((equipM2 / pop).toFixed(2)) : null;
  const reqEquipPerHab = synthesis.appliedCityClass.equipmentM2PerHab ?? null;

  const baseRules: Array<Omit<RegulatoryCheckItem, 'deviation' | 'status'>> = [
    {
      id: 'reg_green_cneru',
      studyId: study.id,
      ruleNameAr: 'حصة المساحات الخضراء للفرد (CNERU 1995)',
      ruleNameFr: `Surface espaces verts par habitant (${synthesis.appliedCityClass.labelFr})`,
      category: 'Espaces verts',
      requiredValue: requiredGreen,
      comparator: '>=',
      projectValue: greenPerHab,
      unit: 'm²/hab',
      source: synthesis.appliedCityClass.sourceCitation,
      origin: 'norme_officielle',
    },
    {
      id: 'reg_equip_cneru',
      studyId: study.id,
      ruleNameAr: 'النسبة الإجمالية للتجهيزات العمومية للفرد (CNERU)',
      ruleNameFr: 'Ratio global équipements publics par habitant',
      category: 'Équipements publics',
      requiredValue: reqEquipPerHab,
      comparator: '>=',
      projectValue: equipPerHab,
      unit: 'm²/hab',
      source: synthesis.appliedCityClass.sourceCitation,
      origin: 'norme_officielle',
    },
    {
      id: 'reg_land_balance',
      studyId: study.id,
      ruleNameAr: 'توازن التخصيصات العقارية (عدم تجاوز المساحة الإجمالية)',
      ruleNameFr: 'Équilibre du bilan foncier (Somme <= Superficie brute)',
      category: 'Foncier',
      requiredValue: totalM2,
      comparator: '<=',
      projectValue: allocatedM2,
      unit: 'm²',
      source: 'Règle de cohérence foncière POS',
      origin: 'norme_officielle',
    },
    {
      id: 'reg_equip_deficit',
      studyId: study.id,
      ruleNameAr: 'تغطية العجز في التجهيزات العمومية المبرمجة',
      ruleNameFr: 'Déficit en unités d’équipements programmées',
      category: 'Programmation',
      requiredValue: 0,
      comparator: '<=',
      projectValue: synthesis.totals.deficitUnits,
      unit: 'unités',
      source: 'Grille CNERU 1995 / Cours Msila',
      origin: 'norme_officielle',
      notes: 'Vise un déficit nul après insertion des unités proposées.',
    },
    {
      id: 'reg_ces_pos',
      studyId: study.id,
      ruleNameAr: 'معامل شغل السطح الأقصى (C.E.S)',
      ruleNameFr: 'Coefficient d’Emprise au Sol (C.E.S)',
      category: 'Réglementation POS',
      requiredValue: cesReglementaire,
      comparator: '<=',
      projectValue: actualCes,
      unit: 'ratio',
      source: cesReglementaire !== null ? 'Règlement POS saisi par utilisateur' : 'Non défini dans les 3 documents',
      origin: 'valeur_utilisateur',
    },
    {
      id: 'reg_cos_pos',
      studyId: study.id,
      ruleNameAr: 'معامل شغل الأراضي الأقصى (C.O.S)',
      ruleNameFr: 'Coefficient d’Occupation du Sol (C.O.S)',
      category: 'Réglementation POS',
      requiredValue: cosReglementaire,
      comparator: '<=',
      projectValue: study.ratios?.cos ?? null,
      unit: 'ratio',
      source: cosReglementaire !== null ? 'Règlement POS saisi par utilisateur' : 'Non défini dans les 3 documents',
      origin: 'valeur_utilisateur',
    },
  ];

  const evaluated = baseRules.map(evaluateRegulatoryRule);
  const custom = (params.customRules || []).map(evaluateRegulatoryRule);
  return [...evaluated, ...custom];
}

/**
 * Audit de Qualité des Données (Data Quality Check) :
 * détecte les valeurs manquantes, incohérences foncières, géométries invalides, doublons et normes manquantes.
 */
export function runDataQualityCheck(params: {
  study: UrbanStudy | undefined;
  facilities: UrbanFacilityItem[];
  gisLayers: GisLayer[];
  synthesis: ProgrammingSynthesis | null;
}): DataQualityIssue[] {
  const issues: DataQualityIssue[] = [];
  const { study, facilities, gisLayers, synthesis } = params;

  if (!study) {
    issues.push({
      id: 'dq_no_study',
      severity: 'error',
      module: 'Projet',
      messageAr: 'لا توجد دراسة عمرانية نشطة في قاعدة البيانات.',
      messageFr: 'Aucune étude urbaine active trouvée.',
    });
    return issues;
  }

  // 1. Population & Superficie checks
  const pop = synthesis?.populationReference ?? study.targetPopulation;
  if (!pop || pop <= 0) {
    issues.push({
      id: 'dq_pop_missing',
      severity: 'error',
      module: 'Démographie',
      messageAr: 'التعداد السكاني المرجعي مفقود أو يساوي 0 (يتعذر حساب الاحتياجات).',
      messageFr: 'Impossible de calculer le besoin : la population de référence est manquante ou nulle.',
      field: 'populationActuelle',
    });
  }

  if (!study.grossAreaHa || study.grossAreaHa <= 0) {
    issues.push({
      id: 'dq_area_missing',
      severity: 'error',
      module: 'Foncier',
      messageAr: 'المساحة الإجمالية لمحيط الدراسة مفقودة أو غير صالحة.',
      messageFr: 'Superficie totale du périmètre manquante ou <= 0.',
      field: 'grossAreaHa',
    });
  }

  // 2. Land balance vs perimeter exceedance
  const totalM2 = study.grossAreaHa * 10000;
  const allocated =
    study.zoning.residentialCollectiveM2 +
    study.zoning.residentialIndividualM2 +
    study.zoning.publicFacilitiesM2 +
    study.zoning.roadsCirculationM2 +
    study.zoning.greenSpacesParksM2 +
    study.zoning.commercialActivitiesM2 +
    study.zoning.undevelopedReserveM2;

  if (totalM2 > 0 && study.zoning.publicFacilitiesM2 > totalM2) {
    issues.push({
      id: 'dq_eq_exceeds_total',
      severity: 'error',
      module: 'Foncier',
      messageAr: 'خطأ جسيم: مساحة التجهيزات العمومية تتجاوز المساحة الإجمالية للمشروع.',
      messageFr: 'Erreur : Surface équipements > Surface territoire.',
      field: 'publicFacilitiesM2',
    });
  }

  if (totalM2 > 0 && Math.abs(totalM2 - allocated) > 10) {
    const over = allocated > totalM2;
    issues.push({
      id: 'dq_land_mismatch',
      severity: over ? 'error' : 'warning',
      module: 'Bilan Foncier',
      messageAr: over
        ? `مجموع التخصيصات (${allocated.toLocaleString()} م²) يتجاوز المساحة الإجمالية (${totalM2.toLocaleString()} م²).`
        : `يوجد فارق غير مخصص قدره ${(totalM2 - allocated).toLocaleString()} م² في الميزان العقاري.`,
      messageFr: over
        ? `Dépassement foncier : Affectations (${allocated.toLocaleString()} m²) > Superficie (${totalM2.toLocaleString()} m²).`
        : `Écart non affecté de ${(totalM2 - allocated).toLocaleString()} m² dans le bilan foncier.`,
    });
  }

  // 3. TOL check
  const tol = study.programmingConfig?.tol ?? study.householdSize;
  if (tol && Math.abs(tol - CNERU_DEFAULT_TOL) > 0.1) {
    issues.push({
      id: 'dq_tol_custom',
      severity: 'suggestion',
      module: 'Démographie',
      messageAr: `معامل شغل المسكن المضبوط (${tol}) يختلف عن المعيار الوطني CNERU 1995 (${CNERU_DEFAULT_TOL}). تأكد من توثيق مصدر RGPH.`,
      messageFr: `TOL utilisateur (${tol}) différent de la référence CNERU 1995 (${CNERU_DEFAULT_TOL}). Mentionner la source locale.`,
    });
  }

  // 4. Duplicate facility names check
  const studyFacs = facilities.filter((f) => f.studyId === study.id);
  const seenNames = new Set<string>();
  for (const fac of studyFacs) {
    const key = fac.name.trim().toLowerCase();
    if (seenNames.has(key)) {
      issues.push({
        id: `dq_dup_fac_${fac.id}`,
        severity: 'warning',
        module: 'Équipements',
        messageAr: `احتمال تكرار تجهيز مسجل: "${fac.name}".`,
        messageFr: `Doublon potentiel dans l’inventaire des équipements : "${fac.name}".`,
      });
    }
    seenNames.add(key);

    if ((fac.providedAreaM2 || 0) <= 0 && (fac.requiredAreaM2 || 0) <= 0) {
      issues.push({
        id: `dq_fac_area_${fac.id}`,
        severity: 'warning',
        module: 'Équipements',
        messageAr: `التجهيز "${fac.name}" بدون مساحة عقارية مسجلة.`,
        messageFr: `L’équipement "${fac.name}" n’a pas de surface foncière renseignée.`,
      });
    }
  }

  // 5. Invalid GIS geometries
  for (const layer of gisLayers.filter((l) => !l.studyId || l.studyId === study.id)) {
    for (const feat of layer.features) {
      if (
        layer.type === 'vector_polygon' &&
        (!Array.isArray(feat.coordinates) || feat.coordinates.length < 3)
      ) {
        issues.push({
          id: `dq_geom_${feat.id}`,
          severity: 'error',
          module: 'GIS',
          messageAr: `مضلع هندسي غير صالح (< 3 نقاط) في الطبقة "${layer.name}".`,
          messageFr: `Géométrie polygone invalide (< 3 sommets) dans "${layer.name}".`,
        });
      }
      if (layer.type === 'vector_point' && (!Array.isArray(feat.coordinates) || feat.coordinates.length < 2)) {
        issues.push({
          id: `dq_pt_${feat.id}`,
          severity: 'error',
          module: 'GIS',
          messageAr: `نقطة إحداثيات غير مكتملة في الطبقة "${layer.name}".`,
          messageFr: `Coordonnées point invalides dans "${layer.name}".`,
        });
      }
    }
  }

  // 6. Missing regulatory COS/CES notice
  if (!study.dssState?.cosReglementaire || !study.dssState?.cesReglementaire) {
    issues.push({
      id: 'dq_missing_cos_ces',
      severity: 'suggestion',
      module: 'Capacité & Réglementation',
      messageAr: 'معاملات COS/CES غير معرفة في المراجع الثلاثة ولم يتم إدخالها يدوياً لحساب طاقة الاستيعاب القصوى.',
      messageFr: 'COS / CES réglementaires non définis dans les 3 documents ni saisis pour la capacité d’accueil.',
    });
  }

  return issues;
}
