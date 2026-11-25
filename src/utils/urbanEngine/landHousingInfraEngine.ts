/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  DetailedLandBalanceInput,
  DetailedLandBalanceResult,
  ResultCardMetric,
  CarryingCapacityInput,
  CarryingCapacityResult,
  HousingInput,
  HousingResult,
  RoadSegmentSpec,
  RoadNetworkSummary,
  RoadHierarchyType,
  ParkingActivityInput,
  ParkingSummary,
  GreenSpaceResult,
} from '../../types/index.ts';
import { CNERU_DEFAULT_TOL, CNERU_CITY_CLASSES } from '../../data/urbanStandardsDZ.ts';
import { m2ToHa, m2ToKm2, mToKm } from './unitConversion.ts';

/**
 * 1. CALCUL FONCIER COMPLET (Bilan foncier détaillé & validation de dépassement)
 */
export function computeDetailedLandBalance(
  input: DetailedLandBalanceInput
): DetailedLandBalanceResult {
  const warnings: string[] = [];
  const totalM2 = Math.max(0, Number(input.superficieTotaleM2) || 0);
  const logementsM2 = Math.max(0, Number(input.logementsM2) || 0);
  const voirieM2 = Math.max(0, Number(input.voirieM2) || 0);
  const equipementsM2 = Math.max(0, Number(input.equipementsM2) || 0);
  const espacesVertsM2 = Math.max(0, Number(input.espacesVertsM2) || 0);
  const stationnementM2 = Math.max(0, Number(input.stationnementM2) || 0);
  const autresOccupationsM2 = Math.max(0, Number(input.autresOccupationsM2) || 0);

  const sommeAffectationsM2 =
    logementsM2 + voirieM2 + equipementsM2 + espacesVertsM2 + stationnementM2 + autresOccupationsM2;

  const surfaceBatieM2 = Math.max(0, Number(input.surfaceBatieM2) || 0);
  const surfaceNonBatieM2 = Math.max(0, totalM2 - surfaceBatieM2);
  const ecartM2 = Number((totalM2 - sommeAffectationsM2).toFixed(2));
  const isExceeded = totalM2 > 0 && sommeAffectationsM2 > totalM2 + 1;

  if (totalM2 <= 0) {
    warnings.push('Superficie totale du périmètre manquante ou nulle.');
  }
  if (surfaceBatieM2 > totalM2 && totalM2 > 0) {
    warnings.push('Erreur foncière : Surface bâtie au sol > Superficie totale.');
  }
  if (equipementsM2 > totalM2 && totalM2 > 0) {
    warnings.push('Erreur critique : Surface des équipements > Surface du territoire.');
  }
  if (isExceeded && !input.allowGeometricOverlap) {
    warnings.push(
      `Dépassement foncier : Somme des affectations (${sommeAffectationsM2.toLocaleString()} m²) > Superficie totale (${totalM2.toLocaleString()} m²).`
    );
  }

  const pct = (val: number) => (totalM2 > 0 ? Number(((val / totalM2) * 100).toFixed(2)) : 0);

  const items = [
    { key: 'logements', labelAr: 'السكنات والكتل السكنية', labelFr: 'Logements / Habitat', areaM2: logementsM2, areaHa: m2ToHa(logementsM2), percent: pct(logementsM2) },
    { key: 'equipements', labelAr: 'التجهيزات العمومية', labelFr: 'Équipements publics', areaM2: equipementsM2, areaHa: m2ToHa(equipementsM2), percent: pct(equipementsM2) },
    { key: 'voirie', labelAr: 'الشبكة الطرقية', labelFr: 'Voirie & Circulations', areaM2: voirieM2, areaHa: m2ToHa(voirieM2), percent: pct(voirieM2) },
    { key: 'espacesVerts', labelAr: 'المساحات الخضراء', labelFr: 'Espaces verts', areaM2: espacesVertsM2, areaHa: m2ToHa(espacesVertsM2), percent: pct(espacesVertsM2) },
    { key: 'stationnement', labelAr: 'مواقف السيارات', labelFr: 'Stationnement', areaM2: stationnementM2, areaHa: m2ToHa(stationnementM2), percent: pct(stationnementM2) },
    { key: 'autres', labelAr: 'استعمالات أخرى / احتياط', labelFr: 'Autres occupations / Réserve', areaM2: autresOccupationsM2, areaHa: m2ToHa(autresOccupationsM2), percent: pct(autresOccupationsM2) },
  ];

  return {
    superficieTotaleM2: totalM2,
    superficieTotaleHa: Number(m2ToHa(totalM2).toFixed(2)),
    surfaceBatieM2,
    surfaceNonBatieM2,
    sommeAffectationsM2,
    ecartM2,
    isExceeded,
    items,
    warnings,
  };
}

/**
 * 2. DENSITÉS URBAINES TRAÇABLES (Brute, Nette, Résidentielle, Bâtie)
 */
export function computeAllDensities(params: {
  population: number;
  superficieTotaleM2: number;
  surfaceNetteHabitatM2: number;
  logements: number;
  surfaceBatieM2: number | null;
  shonTotaleM2?: number | null;
}): ResultCardMetric[] {
  const areaHa = params.superficieTotaleM2 / 10000;
  const netHa = params.surfaceNetteHabitatM2 / 10000;
  const pop = Math.max(0, params.population || 0);
  const log = Math.max(0, params.logements || 0);

  const bruteVal = areaHa > 0 ? Number((pop / areaHa).toFixed(1)) : null;
  const netteVal = netHa > 0 ? Number((pop / netHa).toFixed(1)) : null;
  const resBruteHa = areaHa > 0 ? Number((log / areaHa).toFixed(1)) : null;
  const resNetteHa = netHa > 0 ? Number((log / netHa).toFixed(1)) : null;

  const builtRatio =
    params.superficieTotaleM2 > 0 && params.surfaceBatieM2 !== null && params.surfaceBatieM2 >= 0
      ? Number((params.surfaceBatieM2 / params.superficieTotaleM2).toFixed(3))
      : null;

  return [
    {
      id: 'densite_brute',
      labelAr: 'الكثافة السكانية الإجمالية (Densité brute)',
      labelFr: 'Densité brute de population',
      value: bruteVal,
      unit: 'habitants/ha',
      formula: 'Population / Superficie totale (ha)',
      inputsUsed: `${pop.toLocaleString()} hab ÷ ${areaHa.toFixed(2)} ha`,
      source: 'Calcul projet (POS / Diagnostic)',
      origin: 'calcul_projet',
      status: bruteVal === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'densite_nette',
      labelAr: 'الكثافة الصافية على الوعاء السكني (Densité nette)',
      labelFr: 'Densité nette résidentielle',
      value: netteVal,
      unit: 'habitants/ha',
      formula: 'Population / Surface nette affectée à l’habitat (ha)',
      inputsUsed: `${pop.toLocaleString()} hab ÷ ${netHa.toFixed(2)} ha`,
      source: 'Définition urbanistique POS (Surface nette habitat)',
      origin: 'calcul_projet',
      status: netteVal === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'densite_residentielle',
      labelAr: 'الكثافة السكنية (Densité résidentielle)',
      labelFr: 'Densité résidentielle (brute / nette)',
      value: resBruteHa,
      unit: 'logements/ha',
      formula: 'Logements / Superficie totale (ha)',
      inputsUsed: `${log.toLocaleString()} logts ÷ ${areaHa.toFixed(2)} ha (Nette: ${resNetteHa ?? 'Non défini'} log/ha)`,
      source: 'Calcul projet',
      origin: 'calcul_projet',
      status: resBruteHa === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'densite_batie',
      labelAr: 'كثافة البناء / معامل البصمة الأرضية (Densité bâtie)',
      labelFr: 'Densité bâtie (Emprise / Superficie)',
      value: builtRatio,
      unit: 'ratio CES',
      formula: 'Surface bâtie au sol / Superficie totale',
      inputsUsed:
        params.surfaceBatieM2 !== null
          ? `${params.surfaceBatieM2.toLocaleString()} m² ÷ ${params.superficieTotaleM2.toLocaleString()} m²`
          : 'Surface bâtie non renseignée',
      source: 'Données projet',
      origin: 'valeur_utilisateur',
      status: builtRatio === null ? 'non_defini' : 'calcule',
    },
  ];
}

/**
 * 3. CAPACITÉ D'ACCUEIL — Strictement sans COS/CES inventés !
 */
export function computeCarryingCapacity(input: CarryingCapacityInput): CarryingCapacityResult {
  const missingRegulatoryParams: string[] = [];
  const baseArea =
    input.surfaceConstructibleM2 && input.surfaceConstructibleM2 > 0
      ? input.surfaceConstructibleM2
      : Math.max(0, input.superficieM2);

  if (baseArea <= 0) {
    missingRegulatoryParams.push('Superficie constructible ou totale manquante');
  }

  let empriseSolMaxM2: number | null = null;
  if (input.ces !== null && input.ces > 0 && baseArea > 0) {
    empriseSolMaxM2 = Math.round(baseArea * input.ces);
  } else {
    missingRegulatoryParams.push('C.E.S non défini dans les 3 documents ni saisi par l’utilisateur');
  }

  let shonConstructibleMaxM2: number | null = null;
  if (input.cos !== null && input.cos > 0 && baseArea > 0) {
    shonConstructibleMaxM2 = Math.round(baseArea * input.cos);
  } else if (
    empriseSolMaxM2 !== null &&
    input.nombreEtages !== null &&
    input.nombreEtages > 0
  ) {
    shonConstructibleMaxM2 = Math.round(empriseSolMaxM2 * input.nombreEtages);
  } else {
    missingRegulatoryParams.push('C.O.S (ou nombre d’étages + CES) non défini');
  }

  let capaciteLogements: number | null = null;
  if (
    shonConstructibleMaxM2 !== null &&
    input.surfaceMoyenneLogementM2 !== null &&
    input.surfaceMoyenneLogementM2 > 0
  ) {
    capaciteLogements = Math.floor(shonConstructibleMaxM2 / input.surfaceMoyenneLogementM2);
  } else if (shonConstructibleMaxM2 !== null) {
    missingRegulatoryParams.push('Surface moyenne par logement non définie');
  }

  const tailleMenage = input.tailleMenage > 0 ? input.tailleMenage : CNERU_DEFAULT_TOL;
  const capacitePopulation =
    capaciteLogements !== null ? Math.round(capaciteLogements * tailleMenage) : null;

  const besoinEquipementsEstimeM2 =
    capacitePopulation !== null &&
    input.normEquipmentM2PerHab !== null &&
    input.normEquipmentM2PerHab > 0
      ? Math.round(capacitePopulation * input.normEquipmentM2PerHab)
      : null;

  const metrics: ResultCardMetric[] = [
    {
      id: 'cap_emprise',
      labelAr: 'أقصى بصمة بناء مسموحة (Emprise CES)',
      labelFr: 'Emprise au sol maximale',
      value: empriseSolMaxM2,
      unit: 'm²',
      formula: 'Surface constructible × CES',
      inputsUsed: input.ces ? `${baseArea.toLocaleString()} m² × ${input.ces}` : 'CES non défini',
      source: input.ces ? 'Paramètre réglementaire / utilisateur' : 'Non défini dans le référentiel',
      origin: input.ces ? 'valeur_utilisateur' : 'hypothese',
      status: empriseSolMaxM2 === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'cap_shon',
      labelAr: 'المساحة المبنية الإجمالية الممكنة (SHON)',
      labelFr: 'Capacité bâtie maximale (SHON)',
      value: shonConstructibleMaxM2,
      unit: 'm²',
      formula: input.cos ? 'Surface constructible × COS' : 'Emprise CES × Nombre d’étages',
      inputsUsed: input.cos
        ? `${baseArea.toLocaleString()} m² × ${input.cos}`
        : empriseSolMaxM2 && input.nombreEtages
        ? `${empriseSolMaxM2.toLocaleString()} m² × ${input.nombreEtages} niveaux`
        : 'COS / étages non définis',
      source: input.cos || input.nombreEtages ? 'Paramètre POS / utilisateur' : 'Non défini dans le référentiel',
      origin: input.cos || input.nombreEtages ? 'valeur_utilisateur' : 'hypothese',
      status: shonConstructibleMaxM2 === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'cap_logements',
      labelAr: 'طاقة الاستيعاب من المساكن',
      labelFr: 'Capacité d’accueil en logements',
      value: capaciteLogements,
      unit: 'logements',
      formula: 'SHON max / Surface moyenne logement',
      inputsUsed:
        shonConstructibleMaxM2 && input.surfaceMoyenneLogementM2
          ? `${shonConstructibleMaxM2.toLocaleString()} m² ÷ ${input.surfaceMoyenneLogementM2} m²`
          : 'Paramètres manquants',
      source: 'Calcul capacité foncière',
      origin: 'calcul_projet',
      status: capaciteLogements === null ? 'non_defini' : 'calcule',
    },
    {
      id: 'cap_population',
      labelAr: 'طاقة الاستيعاب السكانية',
      labelFr: 'Capacité d’accueil en population',
      value: capacitePopulation,
      unit: 'habitants',
      formula: 'Capacité logements × Taille ménage / TOL',
      inputsUsed:
        capaciteLogements !== null
          ? `${capaciteLogements.toLocaleString()} logts × ${tailleMenage}`
          : 'Capacité logements non calculable',
      source: 'Calcul capacité + Référentiel TOL',
      origin: 'calcul_projet',
      status: capacitePopulation === null ? 'non_defini' : 'calcule',
    },
  ];

  return {
    surfaceConstructibleUtiliseeM2: baseArea,
    empriseSolMaxM2,
    shonConstructibleMaxM2,
    capaciteLogements,
    capacitePopulation,
    besoinEquipementsEstimeM2,
    missingRegulatoryParams,
    metrics,
  };
}

/**
 * 4. MODULE LOGEMENT
 */
export function computeHousingNeeds(input: HousingInput): HousingResult {
  const warnings: string[] = [];
  const pop = Math.max(0, Number(input.population) || 0);
  const tailleMenage =
    input.tailleMoyenneMenage > 0 ? input.tailleMoyenneMenage : 5.0;
  const tol = input.tol > 0 ? input.tol : CNERU_DEFAULT_TOL;
  const existants = Math.max(0, Number(input.logementsExistants) || 0);
  const projetes = Math.max(0, Number(input.logementsProjetes) || 0);

  if (pop === 0) warnings.push('Population manquante ou nulle.');

  const menages = Math.round(pop / tailleMenage);
  const besoinLogementsMenages = menages;
  const besoinLogementsTol = Math.round(pop / tol);
  const deficitActuel = Math.max(0, besoinLogementsTol - existants);
  const besoinFuturTotal = besoinLogementsTol;
  const ecartAvecProjet = projetes - (existants + deficitActuel);

  const capaciteFonciereLogements =
    input.surfaceConstructibleHabitatM2 > 0 &&
    input.surfaceMoyenneLogementM2 &&
    input.surfaceMoyenneLogementM2 > 0
      ? Math.floor(input.surfaceConstructibleHabitatM2 / input.surfaceMoyenneLogementM2)
      : null;

  return {
    menages,
    besoinLogementsMenages,
    besoinLogementsTol,
    deficitActuel,
    besoinFuturTotal,
    ecartAvecProjet,
    capaciteFonciereLogements,
    sourceTol:
      Math.abs(tol - CNERU_DEFAULT_TOL) < 0.01
        ? 'CNERU 1995 (PDF 3 p.6 : T.O.L = 7.35)'
        : `Hypothèse projet utilisateur (TOL = ${tol})`,
    warnings,
  };
}

/**
 * 5. MODULE VOIRIE
 */
export function computeRoadNetworkSummary(
  segments: RoadSegmentSpec[],
  superficieTotaleM2: number,
  logementsTotal: number,
  population: number
): RoadNetworkSummary {
  const warnings: string[] = [];
  const byHierarchy: Record<RoadHierarchyType, { count: number; lengthM: number; surfaceM2: number }> = {
    voie_principale: { count: 0, lengthM: 0, surfaceM2: 0 },
    voie_secondaire: { count: 0, lengthM: 0, surfaceM2: 0 },
    voie_tertiaire: { count: 0, lengthM: 0, surfaceM2: 0 },
    voie_locale: { count: 0, lengthM: 0, surfaceM2: 0 },
  };

  let totalLengthM = 0;
  let totalSurfaceM2 = 0;

  for (const seg of segments || []) {
    const len = Math.max(0, Number(seg.lengthM) || 0);
    const emp = Math.max(0, Number(seg.empriseM) || Number(seg.widthM) || 0);
    if (len === 0 || emp === 0) {
      warnings.push(`Voie "${seg.name}" présente une longueur ou emprise nulle.`);
    }
    const surf = len * emp;
    totalLengthM += len;
    totalSurfaceM2 += surf;
    if (byHierarchy[seg.hierarchy]) {
      byHierarchy[seg.hierarchy].count += 1;
      byHierarchy[seg.hierarchy].lengthM += len;
      byHierarchy[seg.hierarchy].surfaceM2 += surf;
    }
  }

  const areaKm2 = m2ToKm2(superficieTotaleM2);
  const roadDensityKmKm2 = areaKm2 > 0 ? Number((mToKm(totalLengthM) / areaKm2).toFixed(2)) : null;
  const roadToAreaRatioPct =
    superficieTotaleM2 > 0 ? Number(((totalSurfaceM2 / superficieTotaleM2) * 100).toFixed(2)) : null;

  const cneruInfraMinM2 = logementsTotal >= 400 ? Math.round(population * 3.5) : 0;
  const cneruCheckNote =
    logementsTotal < 400
      ? 'CNERU 1995 (PDF 3 p.73) : < 400 logements — voirie intégrée dans la desserte des îlots.'
      : `CNERU 1995 (PDF 2 p.2 / PDF 3 p.73) : >= 400 logts — infrastructures min. estimées à ${cneruInfraMinM2.toLocaleString()} m² (3.5 m²/hab). Projet : ${Math.round(totalSurfaceM2).toLocaleString()} m².`;

  return {
    totalLengthM: Math.round(totalLengthM),
    totalLengthKm: Number(mToKm(totalLengthM).toFixed(3)),
    totalSurfaceM2: Math.round(totalSurfaceM2),
    totalSurfaceHa: Number(m2ToHa(totalSurfaceM2).toFixed(2)),
    roadDensityKmKm2,
    roadToAreaRatioPct,
    byHierarchy,
    cneruCheckNote,
    warnings,
  };
}

/**
 * 6. MODULE STATIONNEMENT (Strictement Référentiel ou Hypothèse utilisateur)
 */
export function computeParkingDemand(activities: ParkingActivityInput[]): ParkingSummary {
  const warnings: string[] = [];
  let totalPlacesNecessaires = 0;
  let totalPlacesExistantes = 0;
  let hasUndefinedRules = false;
  let allDefined = true;

  const rows = (activities || []).map((act) => {
    const qty = Math.max(0, Number(act.quantityOrArea) || 0);
    const existing = Math.max(0, Number(act.existingPlaces) || 0);
    totalPlacesExistantes += existing;

    if (act.ratioPlacesPerUnit === null || !Number.isFinite(act.ratioPlacesPerUnit)) {
      hasUndefinedRules = true;
      allDefined = false;
      return { ...act, placesNecessaires: null, deficit: null };
    }

    const needed =
      act.unit === 'm2'
        ? Math.ceil((qty / 100) * act.ratioPlacesPerUnit)
        : Math.ceil(qty * act.ratioPlacesPerUnit);

    totalPlacesNecessaires += needed;
    return {
      ...act,
      placesNecessaires: needed,
      deficit: Math.max(0, needed - existing),
    };
  });

  if (hasUndefinedRules) {
    warnings.push(
      'Certains ratios de stationnement sont "Non défini" dans les 3 documents CNERU/Msila : saisissez une hypothèse bureau d’études pour activer le calcul.'
    );
  }

  return {
    rows,
    totalPlacesNecessaires: allDefined || totalPlacesNecessaires > 0 ? totalPlacesNecessaires : null,
    totalPlacesExistantes,
    deficitTotal:
      allDefined || totalPlacesNecessaires > 0
        ? Math.max(0, totalPlacesNecessaires - totalPlacesExistantes)
        : null,
    hasUndefinedRules,
    warnings,
  };
}

/**
 * 7. MODULE ESPACES VERTS (CNERU 1995 & Cours Msila p.7)
 */
export function computeGreenSpaceAnalysis(params: {
  population: number;
  superficieTotaleM2: number;
  superficieVerteProjetM2: number;
}): GreenSpaceResult {
  const pop = Math.max(0, params.population || 0);
  const tot = Math.max(0, params.superficieTotaleM2 || 0);
  const green = Math.max(0, params.superficieVerteProjetM2 || 0);

  // Trouver la norme CNERU selon la strate de population
  const matchedClass =
    CNERU_CITY_CLASSES.find((c) => pop >= c.minPop && (c.maxPop === null || pop <= c.maxPop)) ||
    CNERU_CITY_CLASSES[0];
  const normeCneruM2ParHab = matchedClass.greenSpaceM2PerHab ?? 10;
  const normeMsilaM2ParHab = 20.8; // Cours Msila PDF 1 p.7 : 6.8 + 4 + 10

  const besoinCneruM2 = Math.round(pop * normeCneruM2ParHab);
  const besoinMsilaM2 = Math.round(pop * normeMsilaM2ParHab);

  return {
    superficieTotaleM2: tot,
    superficieVerteProjetM2: green,
    ratioVertPct: tot > 0 ? Number(((green / tot) * 100).toFixed(2)) : 0,
    m2ParHabitantProjet: pop > 0 ? Number((green / pop).toFixed(2)) : 0,
    normeCneruM2ParHab,
    normeMsilaM2ParHab,
    besoinCneruM2,
    besoinMsilaM2,
    deficitCneruM2: Math.max(0, besoinCneruM2 - green),
    deficitMsilaM2: Math.max(0, besoinMsilaM2 - green),
    sourceCitation: `CNERU 1995 (${matchedClass.sourceCitation} : ${normeCneruM2ParHab} m²/hab) | Cours Msila (PDF 1 p.7 : 20.8 m²/hab)`,
  };
}
