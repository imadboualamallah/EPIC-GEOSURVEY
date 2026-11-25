/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CitySizeClassId,
  CitySizeClassSpec,
  DemographicScenarioInput,
  EquipmentNormSpec,
  NormativeVariant,
  NormSectorId,
  ProgramRowResult,
  ProgrammingSynthesis,
  SectorSummaryRow,
  UrbanFacilityItem,
  AefTypologyChoice,
  CemBaseChoice,
  UrbanDiagnosisSummary,
} from '../types/index.ts';
import {
  CNERU_AEF_TYPOLOGIES,
  CNERU_CEM_BASES,
  CNERU_CITY_CLASSES,
  CNERU_DEFAULT_TOL,
  NORMATIVE_CONFLICTS,
  URBAN_EQUIPMENT_NORMS,
} from '../data/urbanStandardsDZ.ts';

export const DEFAULT_DEMOGRAPHIC_SCENARIO: DemographicScenarioInput = {
  populationActuelle: 0, // never assumed: must be provided by the user
  tauxAccroissementPct: 0, // never assumed: must be provided by the user
  horizonAnnees: 10,
  periodeReference: '',
  scenario: 'moyen_terme',
  tol: CNERU_DEFAULT_TOL,
  cityClassOverride: 'auto',
  preferredSource: 'cneru_1995',
  aefTypology: 'auto',
  cemBase: 'auto',
  includeOutsideProgram: false,
};

/**
 * Projection démographique exponentielle standard : P(t) = P_0 * (1 + r)^t
 */
export function computeProjectedPopulation(
  populationActuelle: number,
  tauxAccroissementPct: number,
  horizonAnnees: number
): number {
  const p0 = Math.max(0, Number(populationActuelle) || 0);
  const r = (Number(tauxAccroissementPct) || 0) / 100;
  const t = Math.max(0, Number(horizonAnnees) || 0);
  return Math.round(p0 * Math.pow(1 + r, t));
}

export function detectCitySizeClass(population: number): CitySizeClassSpec {
  const pop = Math.max(0, population);
  const found = CNERU_CITY_CLASSES.find(
    (c) => pop >= c.minPop && (c.maxPop === null || pop <= c.maxPop)
  );
  return found || CNERU_CITY_CLASSES[0];
}

export function getCitySizeClassById(id: CitySizeClassId): CitySizeClassSpec {
  return CNERU_CITY_CLASSES.find((c) => c.id === id) || CNERU_CITY_CLASSES[0];
}

export function getActiveVariant(
  norm: EquipmentNormSpec,
  preferredSource: DemographicScenarioInput['preferredSource']
): NormativeVariant {
  if (
    preferredSource === 'msila_2020' &&
    norm.alternativeVariant &&
    norm.alternativeVariant.sourceDoc === 'msila_2020'
  ) {
    return norm.alternativeVariant;
  }
  return norm;
}

/**
 * Parse numeric capacity from free-text string (e.g. "360 تلميذ", "1,200 مصلٍ")
 */
export function parseNumericCapacity(raw?: string | number): number {
  if (typeof raw === 'number' && !isNaN(raw)) return raw;
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[, ]+/g, '');
  const match = cleaned.match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

/**
 * Match an existing/planned UrbanFacilityItem to a normative specification
 */
export function matchFacilityToNorm(fac: UrbanFacilityItem): string | null {
  if (fac.normId) return fac.normId;

  const text = `${fac.name} ${fac.standardNorm}`.toLowerCase();

  if (/ابتدائي|primaire|aef|a\.e\.f/.test(text)) return 'norm_aef';
  if (/متوسط|إكمالية|cem|moyen|e\.f/.test(text)) return 'norm_cem';
  if (/ثانوي|lyc[eé]e/.test(text)) return 'norm_lycee';
  if (/متقنة|technic/.test(text)) return 'norm_technicume';
  if (/تكوين مهني|cfp/.test(text)) return 'norm_cfp';
  if (/حضانة|cr[eè]che/.test(text) && !/روضة|jardin/.test(text)) return 'norm_creche';
  if (/روضة|jardin d'enfants/.test(text)) return 'norm_jardin_enfants';
  if (/نفسي|psycho/.test(text)) return 'norm_psycho_pedagogique';
  if (/قاعة علاج|salle de soins/.test(text)) return 'norm_salle_soins';
  if (/مركز صحي|centre de sant[eé]/.test(text)) return 'norm_centre_sante';
  if (/عيادة متعددة|polyclinique/.test(text)) return 'norm_polyclinique';
  if (/توليد|maternit[eé]/.test(text)) return 'norm_maternite';
  if (/صيدلية|pharmacie/.test(text)) return 'norm_pharmacie';
  if (/مستشفى|h[oô]pital/.test(text)) return 'norm_hopital';
  if (/كرة قدم|football/.test(text)) return 'norm_terrain_foot';
  if (/oms|أومس/.test(text)) return 'norm_salle_oms';
  if (/قاعة رياض|salle de sport|متعددة النشاطات/.test(text)) return 'norm_salle_poly_sport';
  if (/ملعب جواري|هواء طلق|plein air/.test(text)) return 'norm_terrain_plein_air';
  if (/دار الشباب|maison de jeunes/.test(text)) return 'norm_maison_jeunes';
  if (/مسبح|piscine/.test(text)) return 'norm_piscine';
  if (/ملعب بلدي|stade/.test(text)) return 'norm_stade';
  if (/مكتبة|biblioth[eè]que/.test(text)) return 'norm_bibliotheque';
  if (/مركز ثقافي|centre culturel/.test(text)) return 'norm_centre_culturel';
  if (/سينما|مسرح|cin[eé]ma/.test(text)) return 'norm_cinema';
  if (/مسجد|mosqu[eé]e/.test(text)) return 'norm_mosquee';
  if (/مقبرة|cimeti[eè]re/.test(text)) return 'norm_cimetiere';
  if (/بريد|poste/.test(text)) return 'norm_poste_3';
  if (/أمن|شرطة|s[uû]ret[eé]|police/.test(text)) return 'norm_surete_urbaine';
  if (/حماية مدنية|protection civile/.test(text)) return 'norm_protection_civile';
  if (/بلدية|apc/.test(text)) return 'norm_apc';
  if (/مساحات خضراء|حدائق|espaces verts/.test(text)) return 'norm_espaces_verts';
  if (/طرق|voirie/.test(text)) return 'norm_voirie';
  if (/سوق مغط|تجارة تكميلية|march[eé]|compl[eé]mentaire/.test(text)) return 'norm_commerce_comp';
  if (/تجارة|commerce/.test(text)) return 'norm_commerce_1';

  return null;
}

function selectAefTypology(
  choice: AefTypologyChoice,
  scolarisable: number
) {
  if (choice !== 'auto') return CNERU_AEF_TYPOLOGIES[choice];
  if (scolarisable <= 140) return CNERU_AEF_TYPOLOGIES.A_108;
  if (scolarisable <= 260) return CNERU_AEF_TYPOLOGIES.B_216;
  if (scolarisable <= 360) return CNERU_AEF_TYPOLOGIES.C_324;
  return CNERU_AEF_TYPOLOGIES.D_432;
}

function selectCemBase(choice: CemBaseChoice, scolarisable: number) {
  if (choice !== 'auto') return CNERU_CEM_BASES[choice];
  if (scolarisable <= 380) return CNERU_CEM_BASES.base3_324;
  if (scolarisable <= 490) return CNERU_CEM_BASES.base4_432;
  if (scolarisable <= 595) return CNERU_CEM_BASES.base5_540;
  if (scolarisable <= 700) return CNERU_CEM_BASES.base6_648;
  return CNERU_CEM_BASES.base7_756;
}

/**
 * Moteur principal de calcul de la programmation urbaine (CNERU 1995 & Cours Msila)
 */
export function runUrbanProgramming(
  input: DemographicScenarioInput,
  facilitiesForStudy: UrbanFacilityItem[],
  urbanDiagnosis?: UrbanDiagnosisSummary
): ProgrammingSynthesis {
  const effectiveHorizonYears =
    input.scenario === 'actuelle' ? 0 : Math.max(0, Number(input.horizonAnnees) || 0);
  const popActuelle = Math.max(0, Number(input.populationActuelle) || 0);
  const popProjetee = computeProjectedPopulation(
    popActuelle,
    input.tauxAccroissementPct,
    input.horizonAnnees
  );
  const popReference =
    input.scenario === 'actuelle'
      ? popActuelle
      : computeProjectedPopulation(popActuelle, input.tauxAccroissementPct, effectiveHorizonYears);

  const projectionFormula =
    input.scenario === 'actuelle'
      ? `P_réf = P_actuelle = ${popActuelle.toLocaleString()} hab.`
      : `P(${effectiveHorizonYears}) = ${popActuelle.toLocaleString()} × (1 + ${input.tauxAccroissementPct}/100)^${effectiveHorizonYears} = ${popReference.toLocaleString()} hab.`;

  const detectedCityClass = detectCitySizeClass(popReference);
  const appliedCityClass =
    input.cityClassOverride === 'auto'
      ? detectedCityClass
      : getCitySizeClassById(input.cityClassOverride);

  const tol = Math.max(1, Number(input.tol) || CNERU_DEFAULT_TOL);
  const estimatedDwellings = Math.round(popReference / tol);

  // Filter existing physical facilities (status === 'existant' or 'a_renover')
  const existingInventory = facilitiesForStudy.filter(
    (f) => f.status === 'existant' || f.status === 'a_renover'
  );

  // Group existing facilities by matched normId
  const existingByNorm = new Map<
    string,
    { units: number; capacity: number; surfaceM2: number }
  >();

  for (const fac of existingInventory) {
    const normId = matchFacilityToNorm(fac);
    if (!normId) continue;
    const prev = existingByNorm.get(normId) || { units: 0, capacity: 0, surfaceM2: 0 };
    const units = Math.max(1, Number(fac.unitsCount) || 1);
    const cap =
      fac.capacityNumeric && fac.capacityNumeric > 0
        ? fac.capacityNumeric * units
        : parseNumericCapacity(fac.capacity);
    const surf = Number(fac.providedAreaM2) || Number(fac.requiredAreaM2) || 0;
    existingByNorm.set(normId, {
      units: prev.units + units,
      capacity: prev.capacity + cap,
      surfaceM2: prev.surfaceM2 + surf,
    });
  }

  const rows: ProgramRowResult[] = [];

  for (const norm of URBAN_EQUIPMENT_NORMS) {
    const variant = getActiveVariant(norm, input.preferredSource);
    const isOutsideProgram = Boolean(variant.isOutsideProgram);

    const existing = existingByNorm.get(norm.id) || {
      units: 0,
      capacity: 0,
      surfaceM2: 0,
    };

    let targetPopulationCount: number | null = null;
    let theoreticalRawValue = 0;
    let theoreticalUnits = 0;
    let theoreticalCapacityTotal: number | null = null;
    let unitSurfaceM2: number | null = variant.unitSurfaceM2 ?? null;
    let surfaceNeededM2 = 0;
    let totalProgrammedSurfaceM2 = 0;
    let normSummaryAr = '';
    let normSummaryFr = '';
    let formulaTextAr = '';
    let formulaTextFr = '';
    let roundingReasonAr = variant.roundingExplanationAr;
    let roundingReasonFr = variant.roundingExplanationFr;
    let observationAr = variant.conditionsAr || '';
    let observationFr = variant.conditionsFr || '';

    // Skip/zero outside-program items if toggle is off
    if (isOutsideProgram && !input.includeOutsideProgram) {
      normSummaryAr = 'خارج عن البرنامج السكني (يُبرمج على مستوى المدينة)';
      normSummaryFr = 'Hors programme quartier (niveau ville)';
      formulaTextAr = `تصنيف المرجع: ${variant.sourceCitation} — خارج برنامج الحي السكني`;
      formulaTextFr = `${variant.sourceCitation} — Hors programme`;
      observationAr = variant.roundingExplanationAr;
      observationFr = variant.roundingExplanationFr;
    } else if (norm.id === 'norm_aef' && variant.sourceDoc === 'cneru_1995') {
      const pct = variant.ageGroupPercentByClass?.[appliedCityClass.id] ?? 16.01;
      targetPopulationCount = Math.round((popReference * pct) / 100);
      const typo = selectAefTypology(input.aefTypology, targetPopulationCount);
      unitSurfaceM2 = typo.landM2;
      theoreticalRawValue = targetPopulationCount / typo.capacity;
      const whole = Math.floor(theoreticalRawValue);
      const remainder = targetPopulationCount - whole * typo.capacity;
      const minThresholdPupils = 108; // Type A: 3 classes

      if (targetPopulationCount < minThresholdPupils && popReference < (variant.thresholdHab || 1200)) {
        theoreticalUnits = 0;
        observationAr = `دون الحد الأدنى الوظيفي (108 تلميذ / 3 أقسام). يُلحق بأقرب وحدة قاعدية.`;
        observationFr = `En dessous du seuil fonctionnel (108 élèves / 3 classes).`;
      } else if (whole === 0) {
        theoreticalUnits = 1;
        roundingReasonAr = `عدد التلاميذ (${targetPopulationCount}) >= الحد الأدنى (108) -> وحدة واحدة (${typo.labelAr}).`;
        roundingReasonFr = `Élèves (${targetPopulationCount}) >= seuil 108 -> 1 unité (${typo.labelFr}).`;
      } else if (remainder >= minThresholdPupils) {
        theoreticalUnits = whole + 1;
        roundingReasonAr = `باقي التلاميذ (${remainder}) >= الحد الوظيفي (108 تلميذ / 3 أقسام) -> إضافة وحدة إضافية.`;
        roundingReasonFr = `Reliquat (${remainder} él.) >= seuil min. 108 -> +1 unité.`;
      } else {
        theoreticalUnits = whole;
        roundingReasonAr = `باقي التلاميذ (${remainder}) < 108 تلميذ -> يُستوعب دون فتح مؤسسة كاملة جديدة (قاعدة الحد الأدنى ص50).`;
        roundingReasonFr = `Reliquat (${remainder} él.) < 108 -> absorbé sans nouvelle école complète.`;
      }

      theoreticalCapacityTotal = theoreticalUnits * typo.capacity;
      normSummaryAr = `${pct}% (${typo.labelAr})`;
      normSummaryFr = `${pct}% (${typo.labelFr})`;
      formulaTextAr = `التلاميذ (6-12 سنة) = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} تلميذ ÷ ${typo.capacity} (${typo.labelAr}) = ${theoreticalRawValue.toFixed(2)}`;
      formulaTextFr = `Élèves = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ ${typo.capacity} = ${theoreticalRawValue.toFixed(2)}`;
    } else if (norm.id === 'norm_cem' && variant.sourceDoc === 'cneru_1995') {
      const pct = variant.ageGroupPercentByClass?.[appliedCityClass.id] ?? 6.53;
      targetPopulationCount = Math.round((popReference * pct) / 100);
      const base = selectCemBase(input.cemBase, targetPopulationCount);
      unitSurfaceM2 = base.landM2;
      theoreticalRawValue = targetPopulationCount / base.capacity;
      const whole = Math.floor(theoreticalRawValue);
      const remainder = targetPopulationCount - whole * base.capacity;
      const minCemPupils = 324; // Base 3

      if (popReference < (variant.thresholdHab || 4000) && targetPopulationCount < minCemPupils) {
        theoreticalUnits = 0;
        observationAr = `دون عتبة الظهور (4,000 ساكن و324 تلميذ قاعدة 3). التوجيه نحو متوسطة جوارية مجاورة.`;
        observationFr = `Sous le seuil d’apparition (4 000 hab. / 324 él. Base 3).`;
      } else if (whole === 0) {
        theoreticalUnits = 1;
      } else if (remainder >= minCemPupils) {
        theoreticalUnits = whole + 1;
        roundingReasonAr = `باقي التلاميذ (${remainder}) >= الحد الأدنى (القاعدة 3 = 324 تلميذ) -> إضافة وحدة.`;
        roundingReasonFr = `Reliquat (${remainder} él.) >= Base 3 (324 él.) -> +1 CEM.`;
      } else {
        theoreticalUnits = whole;
        roundingReasonAr = `باقي التلاميذ (${remainder}) < 324 تلميذ (القاعدة 3) -> يُستوعب ضمن السعة القائمة.`;
        roundingReasonFr = `Reliquat (${remainder} él.) < 324 -> absorbé sans nouveau CEM.`;
      }

      theoreticalCapacityTotal = theoreticalUnits * base.capacity;
      normSummaryAr = `${pct}% (${base.labelAr})`;
      normSummaryFr = `${pct}% (${base.labelFr})`;
      formulaTextAr = `التلاميذ (13-15 سنة) = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} تلميذ ÷ ${base.capacity} (${base.labelAr}) = ${theoreticalRawValue.toFixed(2)}`;
      formulaTextFr = `Élèves = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ ${base.capacity} = ${theoreticalRawValue.toFixed(2)}`;
    } else if (norm.id === 'norm_lycee' && variant.sourceDoc === 'cneru_1995') {
      const pct = variant.ageGroupPercentByClass?.[appliedCityClass.id] ?? 3.14;
      targetPopulationCount = Math.round((popReference * pct) / 100);
      const cap = variant.unitCapacity || 1000;
      theoreticalRawValue = targetPopulationCount / cap;
      const whole = Math.floor(theoreticalRawValue);
      const remainder = targetPopulationCount - whole * cap;

      if (popReference < (variant.thresholdHab || 16500)) {
        theoreticalUnits = 0;
        observationAr = `دون عتبة الثانوية (${(variant.thresholdHab || 16500).toLocaleString()} ساكن). حسب CNERU ص44: الاكتفاء بملحقات في المتوسطات أو التوجيه لمستوى مجموعة الأحياء.`;
        observationFr = `Sous le seuil lycée (${(variant.thresholdHab || 16500).toLocaleString()} hab.). CNERU p.44 : annexes ou rattachement niveau supérieur.`;
      } else if (whole === 0) {
        theoreticalUnits = 1;
      } else {
        theoreticalUnits = remainder >= 500 ? whole + 1 : whole;
      }
      theoreticalCapacityTotal = theoreticalUnits * cap;
      normSummaryAr = `${pct}% / ثانوية 1000 مقعد (22,000 م²)`;
      normSummaryFr = `${pct}% / Lycée 1 000 pl. (22 000 m²)`;
      formulaTextAr = `التلاميذ (16-18 سنة) = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ 1000 = ${theoreticalRawValue.toFixed(2)}`;
      formulaTextFr = `Élèves = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ 1 000 = ${theoreticalRawValue.toFixed(2)}`;
    } else if (norm.id === 'norm_espaces_verts') {
      const ratio =
        variant.sourceDoc === 'cneru_1995'
          ? appliedCityClass.greenSpaceM2PerHab ?? 15
          : variant.ratioM2PerHab ?? 20.8;
      const neededTotalM2 = Math.round(popReference * ratio);
      theoreticalRawValue = neededTotalM2;
      theoreticalUnits = popReference >= (variant.thresholdHab || 500) ? 1 : 0;
      theoreticalCapacityTotal = neededTotalM2;
      normSummaryAr = `${ratio} م²/ساكن (${variant.sourceDoc === 'cneru_1995' ? appliedCityClass.labelAr.split(':')[0] : 'تفصيل المسيلة'})`;
      normSummaryFr = `${ratio} m²/hab.`;
      formulaTextAr = `المساحة الخضراء = ${popReference.toLocaleString()} ساكن × ${ratio} م²/ساكن = ${neededTotalM2.toLocaleString()} م²`;
      formulaTextFr = `Surface EV = ${popReference.toLocaleString()} × ${ratio} m²/hab. = ${neededTotalM2.toLocaleString()} m²`;
      totalProgrammedSurfaceM2 = neededTotalM2;
      surfaceNeededM2 = Math.max(0, neededTotalM2 - existing.surfaceM2);
    } else if (norm.id === 'norm_voirie') {
      const ratio = variant.ratioM2PerHab ?? 3.5;
      if (estimatedDwellings < 400) {
        theoreticalUnits = 0;
        theoreticalRawValue = 0;
        observationAr = `عدد المساكن (${estimatedDwellings}) < 400 مسكن (CNERU ص73: تُدمج الطرقات ضمن خدمة المسكن ولا تُحسب منفردة).`;
        observationFr = `< 400 logements (${estimatedDwellings}) : CNERU p.73 — voirie incluse dans desserte habitat.`;
      } else {
        const neededTotalM2 = Math.round(popReference * ratio);
        theoreticalRawValue = neededTotalM2;
        theoreticalUnits = 1;
        totalProgrammedSurfaceM2 = neededTotalM2;
        surfaceNeededM2 = Math.max(0, neededTotalM2 - existing.surfaceM2);
      }
      normSummaryAr = `${ratio} م²/ساكن (> 400 مسكن)`;
      normSummaryFr = `${ratio} m²/hab. (≥ 400 logts)`;
      formulaTextAr = `الهياكل الطرقية = ${popReference.toLocaleString()} ساكن × ${ratio} م²/ساكن`;
      formulaTextFr = `Voirie/Infra = ${popReference.toLocaleString()} × ${ratio} m²/hab.`;
    } else if (variant.roundingRule === 'ratio_area_only') {
      const ratio = variant.ratioM2PerHab || 0;
      const totalNeededArea = Math.round(popReference * ratio);
      const unitSurf = variant.unitSurfaceM2 || 0;
      if (variant.thresholdHab && popReference < variant.thresholdHab) {
        theoreticalUnits = 0;
        theoreticalRawValue = unitSurf > 0 ? totalNeededArea / unitSurf : 0;
        observationAr = `دون عتبة الظهور (${variant.thresholdHab.toLocaleString()} ساكن) — إجمالي المساحة النظرية ${totalNeededArea.toLocaleString()} م².`;
        observationFr = `Sous le seuil (${variant.thresholdHab.toLocaleString()} hab.) — surface ratio ${totalNeededArea.toLocaleString()} m².`;
      } else if (unitSurf > 0) {
        theoreticalRawValue = totalNeededArea / unitSurf;
        const whole = Math.floor(theoreticalRawValue);
        const frac = theoreticalRawValue - whole;
        theoreticalUnits = whole === 0 ? 1 : frac >= 0.5 ? whole + 1 : whole;
      } else {
        theoreticalRawValue = totalNeededArea;
        theoreticalUnits = 1;
      }
      totalProgrammedSurfaceM2 =
        unitSurf > 0 ? theoreticalUnits * unitSurf : totalNeededArea;
      surfaceNeededM2 =
        unitSurf > 0
          ? Math.max(0, theoreticalUnits - existing.units) * unitSurf
          : Math.max(0, totalNeededArea - existing.surfaceM2);
      normSummaryAr = `${ratio} م²/ساكن${unitSurf ? ` (${unitSurf.toLocaleString()} م²/وحدة)` : ''}`;
      normSummaryFr = `${ratio} m²/hab.${unitSurf ? ` (${unitSurf.toLocaleString()} m²/u)` : ''}`;
      formulaTextAr = `${popReference.toLocaleString()} × ${ratio} م²/ساكن = ${totalNeededArea.toLocaleString()} م²${unitSurf ? ` ÷ ${unitSurf.toLocaleString()} م² = ${theoreticalRawValue.toFixed(2)}` : ''}`;
      formulaTextFr = `${popReference.toLocaleString()} × ${ratio} = ${totalNeededArea.toLocaleString()} m²${unitSurf ? ` ÷ ${unitSurf.toLocaleString()} = ${theoreticalRawValue.toFixed(2)}` : ''}`;
    } else if (variant.fixedAgeGroupPercent && variant.unitCapacity && variant.unitCapacity < 500) {
      // Crèche, Jardin d'enfants, Msila schools
      const pct = variant.fixedAgeGroupPercent;
      targetPopulationCount = Math.round((popReference * pct) / 100);
      theoreticalRawValue = targetPopulationCount / variant.unitCapacity;
      const whole = Math.floor(theoreticalRawValue);
      const frac = theoreticalRawValue - whole;
      if (variant.thresholdHab && popReference < variant.thresholdHab) {
        theoreticalUnits = 0;
        observationAr = `دون عتبة الظهور (${variant.thresholdHab.toLocaleString()} ساكن).`;
        observationFr = `Sous le seuil d'apparition (${variant.thresholdHab.toLocaleString()} hab.).`;
      } else if (whole === 0) {
        theoreticalUnits = 1;
      } else {
        theoreticalUnits = frac >= 0.45 ? whole + 1 : whole;
      }
      theoreticalCapacityTotal = theoreticalUnits * variant.unitCapacity;
      normSummaryAr = `${pct}% من السكان / ${variant.unitCapacity} مستفيد`;
      normSummaryFr = `${pct}% pop. / ${variant.unitCapacity} places`;
      formulaTextAr = `الفئة المستهدفة = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ ${variant.unitCapacity} = ${theoreticalRawValue.toFixed(2)}`;
      formulaTextFr = `Cible = ${popReference.toLocaleString()} × ${pct}% = ${targetPopulationCount.toLocaleString()} ÷ ${variant.unitCapacity} = ${theoreticalRawValue.toFixed(2)}`;
    } else {
      // Standard threshold_ceil based on populationServedMin..Max
      const popServed =
        variant.populationServedMax ||
        variant.populationServedMin ||
        variant.thresholdHab ||
        10000;
      const threshold = variant.thresholdHab ?? Math.round(popServed * 0.5);
      theoreticalRawValue = popReference / popServed;

      if (popReference < threshold) {
        theoreticalUnits = 0;
        observationAr = `دون عتبة الظهور (${threshold.toLocaleString()} ساكن). يُغطى على مستوى النسيج الأعلى.`;
        observationFr = `Sous le seuil d’apparition (${threshold.toLocaleString()} hab.).`;
      } else {
        const whole = Math.floor(theoreticalRawValue);
        const remainderPop = popReference - whole * popServed;
        if (whole === 0) {
          theoreticalUnits = 1;
          roundingReasonAr = `السكان (${popReference.toLocaleString()}) >= العتبة (${threshold.toLocaleString()}) -> وحدة واحدة.`;
          roundingReasonFr = `Pop. (${popReference.toLocaleString()}) >= seuil (${threshold.toLocaleString()}) -> 1 unité.`;
        } else if (remainderPop >= threshold) {
          theoreticalUnits = whole + 1;
          roundingReasonAr = `الفائض السكاني (${remainderPop.toLocaleString()}) >= عتبة الظهور (${threshold.toLocaleString()}) -> إضافة وحدة.`;
          roundingReasonFr = `Reliquat (${remainderPop.toLocaleString()} hab.) >= seuil (${threshold.toLocaleString()}) -> +1 unité.`;
        } else {
          theoreticalUnits = whole;
          roundingReasonAr = `الفائض السكاني (${remainderPop.toLocaleString()}) < عتبة الظهور (${threshold.toLocaleString()}) -> لا تبرر وحدة جديدة.`;
          roundingReasonFr = `Reliquat (${remainderPop.toLocaleString()} hab.) < seuil (${threshold.toLocaleString()}) -> pas d’unité additionnelle.`;
        }
      }
      theoreticalCapacityTotal = theoreticalUnits * popServed;
      normSummaryAr = `1 / ${variant.populationServedMin && variant.populationServedMin !== popServed ? `${variant.populationServedMin.toLocaleString()}–${popServed.toLocaleString()}` : popServed.toLocaleString()} ساكن`;
      normSummaryFr = `1 / ${popServed.toLocaleString()} hab.`;
      formulaTextAr = `الاحتياج الخام = ${popReference.toLocaleString()} ÷ ${popServed.toLocaleString()} = ${theoreticalRawValue.toFixed(2)} (عتبة: ${threshold.toLocaleString()})`;
      formulaTextFr = `Brut = ${popReference.toLocaleString()} ÷ ${popServed.toLocaleString()} = ${theoreticalRawValue.toFixed(2)} (seuil: ${threshold.toLocaleString()})`;
    }

    const deficitUnits = Math.max(0, theoreticalUnits - existing.units);
    const surplusUnits = Math.max(0, existing.units - theoreticalUnits);
    const unitsToCreate = deficitUnits;

    if (norm.id !== 'norm_espaces_verts' && norm.id !== 'norm_voirie' && variant.roundingRule !== 'ratio_area_only') {
      totalProgrammedSurfaceM2 = unitSurfaceM2 ? theoreticalUnits * unitSurfaceM2 : 0;
      surfaceNeededM2 = unitSurfaceM2 ? unitsToCreate * unitSurfaceM2 : 0;
    }

    const deficitCapacity =
      theoreticalCapacityTotal !== null
        ? Math.max(0, theoreticalCapacityTotal - existing.capacity)
        : 0;
    const surplusCapacity =
      theoreticalCapacityTotal !== null
        ? Math.max(0, existing.capacity - theoreticalCapacityTotal)
        : 0;

    rows.push({
      normId: norm.id,
      code: norm.code,
      sector: norm.sector,
      facilityCategory: norm.facilityCategory,
      nameAr: norm.nameAr,
      nameFr: norm.nameFr,
      nameEn: norm.nameEn,
      activeSource: variant.sourceDoc,
      sourceCitation: variant.sourceCitation,
      populationReference: popReference,
      targetPopulationCount,
      normSummaryAr,
      normSummaryFr,
      theoreticalRawValue,
      theoreticalUnits,
      theoreticalCapacityTotal,
      existingUnits: existing.units,
      existingCapacityTotal: existing.capacity,
      existingSurfaceM2: existing.surfaceM2,
      deficitUnits,
      surplusUnits,
      deficitCapacity,
      surplusCapacity,
      unitsToCreate,
      unitSurfaceM2,
      surfaceNeededM2,
      totalProgrammedSurfaceM2,
      serviceRadiusMinM: variant.serviceRadiusMinM ?? null,
      serviceRadiusMaxM: variant.serviceRadiusMaxM ?? null,
      spatialUnitLevel: variant.spatialUnitLevel,
      roundingRule: variant.roundingRule,
      formulaTextAr,
      formulaTextFr,
      roundingReasonAr,
      roundingReasonFr,
      observationAr:
        observationAr ||
        (unitSurfaceM2 === null
          ? 'المساحة غير محددة في المرجع (Non renseigné)'
          : deficitUnits > 0
          ? `عجز بمقدار ${deficitUnits} وحدة — يُبرمج للإنجاز`
          : surplusUnits > 0
          ? `فائض بمقدار ${surplusUnits} وحدة`
          : theoreticalUnits > 0
          ? 'توازن محقق مع الموجود'
          : 'دون العتبة المرجعية'),
      observationFr:
        observationFr ||
        (unitSurfaceM2 === null
          ? 'Surface non renseignée dans le référentiel'
          : deficitUnits > 0
          ? `Déficit de ${deficitUnits} unité(s) à programmer`
          : surplusUnits > 0
          ? `Excédent de ${surplusUnits} unité(s)`
          : theoreticalUnits > 0
          ? 'Équilibre atteint'
          : 'Sous le seuil de référence'),
      hasConflict: Boolean(norm.conflictId),
      conflictId: norm.conflictId,
      isOutsideProgram,
      ...(() => {
        if (!urbanDiagnosis) return {};
        let spatialPriority: 'haute' | 'moyenne' | 'normale' = 'normale';
        let spatialDiagnosisNoteAr = 'تغطية مكانية ضمن النطاق المقبول.';
        let spatialDiagnosisNoteFr = 'Couverture spatiale dans la norme.';

        if (deficitUnits > 0) {
          if (norm.sector === 'enseignement' && urbanDiagnosis.denseFarSchoolCells > 0) {
            spatialPriority = 'haute';
            spatialDiagnosisNoteAr = `أولوية قصوى: ${urbanDiagnosis.denseFarSchoolCells} خلايا سكنية متوسطة/عالية الكثافة تبعد >1 كم عن أقرب مدرسة (EPIC).`;
            spatialDiagnosisNoteFr = `Priorité haute : ${urbanDiagnosis.denseFarSchoolCells} cellules denses à >1 km d'une école (EPIC).`;
          } else if (norm.sector === 'sante' && urbanDiagnosis.highIntensityFarHealthCells > 0) {
            spatialPriority = 'haute';
            spatialDiagnosisNoteAr = `أولوية قصوى: ${urbanDiagnosis.highIntensityFarHealthCells} خلايا عالية الكثافة تبعد >1 كم عن مرفق صحي (EPIC).`;
            spatialDiagnosisNoteFr = `Priorité haute : ${urbanDiagnosis.highIntensityFarHealthCells} cellules haute densité à >1 km d'une structure de santé (EPIC).`;
          } else if (norm.sector === 'voirie_espaces_verts' && urbanDiagnosis.highIntensityNoGreenCells > 0) {
            spatialPriority = 'haute';
            spatialDiagnosisNoteAr = `أولوية بيئية: ${urbanDiagnosis.highIntensityNoGreenCells} خلايا عالية الكثافة بلا غطاء أخضر (متوسط ${urbanDiagnosis.greenCoverageMeanPct}%).`;
            spatialDiagnosisNoteFr = `Priorité verte : ${urbanDiagnosis.highIntensityNoGreenCells} cellules haute densité sans espace vert (moy. ${urbanDiagnosis.greenCoverageMeanPct}%).`;
          } else if (norm.sector === 'voirie_espaces_verts' && urbanDiagnosis.informalPatternCells > 0) {
            spatialPriority = 'haute';
            spatialDiagnosisNoteAr = `أولوية شبكية: ${urbanDiagnosis.informalPatternCells} خلايا بنسيج متراص وبصمات صغيرة (<50 م²).`;
            spatialDiagnosisNoteFr = `Priorité VRD : ${urbanDiagnosis.informalPatternCells} cellules à tissu dense/petit bâti (<50 m²).`;
          } else if (
            urbanDiagnosis.builtUpIntensityShares.High + urbanDiagnosis.builtUpIntensityShares.Medium >= 0.35
          ) {
            spatialPriority = 'moyenne';
            spatialDiagnosisNoteAr = `تركز حضري (${Math.round((urbanDiagnosis.builtUpIntensityShares.High + urbanDiagnosis.builtUpIntensityShares.Medium) * 100)}% نسيج متوسط/مرتفع) يدعم برمجة العجز.`;
            spatialDiagnosisNoteFr = `Tissu dense/moyen (${Math.round((urbanDiagnosis.builtUpIntensityShares.High + urbanDiagnosis.builtUpIntensityShares.Medium) * 100)}%) justifiant la programmation.`;
          } else {
            spatialDiagnosisNoteAr = `عجز مرجعي ضمن نسيج منخفض الكثافة (${Math.round(urbanDiagnosis.builtUpIntensityShares.Low * 100)}%).`;
            spatialDiagnosisNoteFr = `Déficit normatif en secteur faible densité (${Math.round(urbanDiagnosis.builtUpIntensityShares.Low * 100)}%).`;
          }
        }
        return { spatialPriority, spatialDiagnosisNoteAr, spatialDiagnosisNoteFr };
      })(),
    });
  }

  // Sector summary aggregation
  const sectorMap = new Map<NormSectorId, SectorSummaryRow>();
  let totalSurfaceNeededAll = 0;

  for (const r of rows) {
    const cur = sectorMap.get(r.sector) || {
      sector: r.sector,
      theoreticalUnits: 0,
      existingUnits: 0,
      deficitUnits: 0,
      surplusUnits: 0,
      unitsToCreate: 0,
      surfaceNeededM2: 0,
      sharePercent: 0,
    };
    cur.theoreticalUnits += r.theoreticalUnits;
    cur.existingUnits += r.existingUnits;
    cur.deficitUnits += r.deficitUnits;
    cur.surplusUnits += r.surplusUnits;
    cur.unitsToCreate += r.unitsToCreate;
    cur.surfaceNeededM2 += r.surfaceNeededM2;
    totalSurfaceNeededAll += r.surfaceNeededM2;
    sectorMap.set(r.sector, cur);
  }

  const sectorSummary = Array.from(sectorMap.values()).map((s) => ({
    ...s,
    sharePercent:
      totalSurfaceNeededAll > 0
        ? Math.round((s.surfaceNeededM2 / totalSurfaceNeededAll) * 1000) / 10
        : 0,
  }));

  const proposedProgramRows = rows.filter((r) => r.unitsToCreate > 0);

  return {
    populationActuelle: popActuelle,
    populationProjetee: popProjetee,
    populationReference: popReference,
    effectiveHorizonYears,
    projectionFormula,
    scenario: input.scenario,
    detectedCityClass,
    appliedCityClass,
    estimatedDwellings,
    globalLandBalance: {
      habitatM2: appliedCityClass.habitatM2PerHab
        ? Math.round(popReference * appliedCityClass.habitatM2PerHab)
        : null,
      infraM2: appliedCityClass.infraM2PerHab
        ? Math.round(popReference * appliedCityClass.infraM2PerHab)
        : null,
      greenSpacesM2: appliedCityClass.greenSpaceM2PerHab
        ? Math.round(popReference * appliedCityClass.greenSpaceM2PerHab)
        : null,
      theoreticalGlobalEquipM2: appliedCityClass.equipmentM2PerHab
        ? Math.round(popReference * appliedCityClass.equipmentM2PerHab)
        : null,
    },
    totals: {
      theoreticalUnits: rows.reduce((sum, r) => sum + r.theoreticalUnits, 0),
      existingUnits: rows.reduce((sum, r) => sum + r.existingUnits, 0),
      deficitUnits: rows.reduce((sum, r) => sum + r.deficitUnits, 0),
      surplusUnits: rows.reduce((sum, r) => sum + r.surplusUnits, 0),
      unitsToCreate: rows.reduce((sum, r) => sum + r.unitsToCreate, 0),
      totalSurfaceNeededM2: totalSurfaceNeededAll,
      totalSurfaceNeededHa: Number((totalSurfaceNeededAll / 10000).toFixed(2)),
      existingFacilitiesRecordsCount: existingInventory.length,
    },
    rows,
    proposedProgramRows,
    sectorSummary,
    activeConflicts: NORMATIVE_CONFLICTS,
  };
}
