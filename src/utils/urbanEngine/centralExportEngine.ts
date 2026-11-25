/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  UrbanStudy,
  OfficeSettings,
  ProgrammingSynthesis,
  DemographyResult,
  DetailedLandBalanceResult,
  ResultCardMetric,
  HousingResult,
  RoadNetworkSummary,
  ParkingSummary,
  GreenSpaceResult,
  ScenarioComparatorResult,
  RegulatoryCheckItem,
  DataQualityIssue,
  SpatialCoverageResult,
  EpicAnalysisResult,
  UrbanDiagnosisSummary,
  UnifiedDataLayerSnapshot,
  TraceabilityRecord,
} from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';

/**
 * Central Export Engine :
 *   - Export CSV (UTF-8 BOM compatible Excel)
 *   - Export Excel (.xls HTML workbook)
 *   - Export GeoJSON
 *   - Impression PDF structurée (window.print)
 */
export function exportCsvRows(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const escape = (v: string | number | null | undefined) => {
    const str = v === null || v === undefined ? '' : String(v);
    return `"${str.replace(/"/g, '""')}"`;
  };
  const csv =
    '\uFEFF' +
    [headers.map(escape).join(';'), ...rows.map((r) => r.map(escape).join(';'))].join('\r\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.csv') ? fileName : `${fileName}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportExcelHtmlWorkbook(
  fileName: string,
  sheets: Array<{
    sheetName: string;
    headers: string[];
    rows: Array<Array<string | number | null | undefined>>;
  }>
) {
  const tablesHtml = sheets
    .map(
      (s) => `
      <h3>${s.sheetName}</h3>
      <table border="1" cellspacing="0" cellpadding="4">
        <thead><tr>${s.headers.map((h) => `<th style="background:#eff6ff;font-weight:bold;">${h}</th>`).join('')}</tr></thead>
        <tbody>
          ${s.rows
            .map((r) => `<tr>${r.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`)
            .join('')}
        </tbody>
      </table><br/>`
    )
    .join('\n');

  const html = `<!DOCTYPE html>
  <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
  <head><meta charset="UTF-8" /></head>
  <body>${tablesHtml}</body>
  </html>`;

  const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.xls') ? fileName : `${fileName}.xls`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportGeoJsonCollection(fileName: string, featureCollection: object) {
  const blob = new Blob([JSON.stringify(featureCollection, null, 2)], {
    type: 'application/geo+json;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.geojson') ? fileName : `${fileName}.geojson`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface AutomatedReportBundle {
  generatedAt: string;
  studyTitle: string;
  studyRef: string;
  officeName: string;
  sections: Array<{
    number: number;
    titleAr: string;
    titleFr: string;
    summaryAr: string;
    summaryFr: string;
    keyMetrics: Array<{ label: string; value: string }>;
  }>;
  recommendationsAr: string[];
  recommendationsFr: string[];
}

/**
 * Construit les 16 sections réglementaires du Rapport Automatique d'Étude d'Urbanisme
 * à partir exclusivement des résultats calculés du projet actif.
 */
export function generateAutomated16SectionReport(params: {
  study: UrbanStudy;
  settings: OfficeSettings;
  language: Language;
  demography: DemographyResult;
  programming: ProgrammingSynthesis;
  landBalance: DetailedLandBalanceResult;
  densities: ResultCardMetric[];
  housing: HousingResult;
  roads: RoadNetworkSummary;
  parking: ParkingSummary;
  greenSpaces: GreenSpaceResult;
  spatialCoverage: SpatialCoverageResult;
  scenarios: ScenarioComparatorResult;
  regulatory: RegulatoryCheckItem[];
  dataQuality: DataQualityIssue[];
  epicAnalysis?: EpicAnalysisResult;
  urbanDiagnosis?: UrbanDiagnosisSummary;
  dataLayer?: UnifiedDataLayerSnapshot;
  traceability?: TraceabilityRecord[];
}): AutomatedReportBundle {
  const {
    study,
    settings,
    demography,
    programming,
    landBalance,
    densities,
    housing,
    roads,
    parking,
    greenSpaces,
    spatialCoverage,
    scenarios,
    regulatory,
    dataQuality,
    epicAnalysis,
    urbanDiagnosis,
    dataLayer,
  } = params;

  const nonConformes = regulatory.filter((r) => r.status === 'non_conforme');
  const recommendationsAr: string[] = [];
  const recommendationsFr: string[] = [];

  if (programming.totals.deficitUnits > 0) {
    recommendationsAr.push(
      `إدراج ${programming.totals.deficitUnits} وحدة تجهيز عمومي لسد العجز وتخصيص وعاء عقاري إجمالي قدره ${programming.totals.totalSurfaceNeededHa} هكتار وفق الشبكة النظرية (${programming.appliedCityClass.sourceCitation}).`
    );
    recommendationsFr.push(
      `Programmer ${programming.totals.deficitUnits} unités d’équipements publics mobilisant ${programming.totals.totalSurfaceNeededHa} ha selon la grille de référence.`
    );
  }
  if (greenSpaces.deficitCneruM2 > 0) {
    recommendationsAr.push(
      `تدعيم المساحات الخضراء بعجز ${greenSpaces.deficitCneruM2.toLocaleString()} م² لبلوغ معيار CNERU (${greenSpaces.normeCneruM2ParHab} م²/ساكن).`
    );
    recommendationsFr.push(
      `Renforcer les espaces verts de ${greenSpaces.deficitCneruM2.toLocaleString()} m² pour atteindre le seuil CNERU (${greenSpaces.normeCneruM2ParHab} m²/hab).`
    );
  }
  if (spatialCoverage.populationSousDesservie > 0) {
    recommendationsAr.push(
      `إعادة توزيع التجهيزات الجوارية لتغطية ${spatialCoverage.populationSousDesservie.toLocaleString()} نسمة تقع خارج نطاق ${spatialCoverage.radiusM} م.`
    );
    recommendationsFr.push(
      `Rééquilibrer l’implantation pour couvrir les ${spatialCoverage.populationSousDesservie.toLocaleString()} hab. situés au-delà du rayon de ${spatialCoverage.radiusM} m.`
    );
  }
  for (const nc of nonConformes) {
    recommendationsAr.push(`تصحيح عدم المطابقة في "${nc.ruleNameAr}" (الفارق: ${nc.deviation} ${nc.unit}).`);
    recommendationsFr.push(`Corriger la non-conformité "${nc.ruleNameFr}" (écart : ${nc.deviation} ${nc.unit}).`);
  }
  if (urbanDiagnosis) {
    recommendationsAr.push(...urbanDiagnosis.priorityAlertsAr);
    recommendationsFr.push(...urbanDiagnosis.priorityAlertsFr);
  }
  if (recommendationsAr.length === 0) {
    recommendationsAr.push('جميع المؤشرات المحسوبة ضمن النطاق المرجعي المستهدف.');
    recommendationsFr.push('Tous les indicateurs calculés sont conformes aux cibles de référence.');
  }

  const dBrute = densities.find((d) => d.id === 'densite_brute')?.value;
  const dNette = densities.find((d) => d.id === 'densite_nette')?.value;

  const sections: AutomatedReportBundle['sections'] = [
    {
      number: 1,
      titleAr: '1. تقديم المشروع ومكتب الدراسات',
      titleFr: '1. Présentation',
      summaryAr: `${study.title} — إعداد ${settings.officeName} تحت إشراف ${settings.cabinetLeader}.`,
      summaryFr: `${study.title} — Établi par ${settings.officeName} (${settings.cabinetLeader}).`,
      keyMetrics: [
        { label: 'Référence', value: study.reference },
        { label: 'Phase', value: study.planningStage },
      ],
    },
    {
      number: 2,
      titleAr: '2. المعطيات العامة والمجالية',
      titleFr: '2. Données générales',
      summaryAr: `المنطقة: ${study.studyAreaName}، بلدية ${study.commune}، ولاية ${study.wilaya}، بنظام الإحداثيات ${study.crs}.`,
      summaryFr: `Site : ${study.studyAreaName}, Commune de ${study.commune}, Wilaya de ${study.wilaya} (${study.crs}).`,
      keyMetrics: [
        { label: 'Superficie brute', value: `${study.grossAreaHa} ha` },
        { label: 'CRS', value: study.crs },
      ],
    },
    {
      number: 3,
      titleAr: '3. السكان والتركيبة الأسرية',
      titleFr: '3. Population',
      summaryAr: `السكان الحاليون ${demography.populationActuelle.toLocaleString()} نسمة موزعين على ${demography.menagesActuels.toLocaleString()} أسرة.`,
      summaryFr: `Population actuelle : ${demography.populationActuelle.toLocaleString()} hab. (${demography.menagesActuels.toLocaleString()} ménages).`,
      keyMetrics: [
        { label: 'P0', value: `${demography.populationActuelle.toLocaleString()} hab` },
        { label: 'Ménages P0', value: `${demography.menagesActuels.toLocaleString()}` },
      ],
    },
    {
      number: 4,
      titleAr: '4. الإسقاط الديموغرافي',
      titleFr: '4. Projection démographique',
      summaryAr: `طريقة الحساب: ${demography.methodeUtilisee} بمعدل ${demography.tauxAccroissementPct}% لأفق ${demography.horizonAnnees} سنة (${demography.formule}).`,
      summaryFr: `Méthode ${demography.methodeUtilisee} (${demography.tauxAccroissementPct}%/an sur ${demography.horizonAnnees} ans) : ${demography.formule}`,
      keyMetrics: [
        { label: 'Population projetée', value: `${demography.populationProjetee.toLocaleString()} hab` },
        { label: 'Taux annuel', value: `${demography.tauxAccroissementPct}%` },
      ],
    },
    {
      number: 5,
      titleAr: '5. منهجية البرمجة العمرانية والمرجعية',
      titleFr: '5. Programmation',
      summaryAr: `صنف المدينة: ${programming.appliedCityClass.labelAr} — معامل شغل المسكن TOL = ${study.programmingConfig?.tol ?? study.householdSize}.`,
      summaryFr: `Strate CNERU : ${programming.appliedCityClass.labelFr} — TOL = ${study.programmingConfig?.tol ?? study.householdSize}.`,
      keyMetrics: [
        { label: 'Pop. référence', value: `${programming.populationReference.toLocaleString()} hab` },
        { label: 'Référentiel', value: study.dssState?.referentielVersion || 'CNERU 1995 / Msila 2020' },
      ],
    },
    {
      number: 6,
      titleAr: '6. ميزان التجهيزات العمومية',
      titleFr: '6. Équipements',
      summaryAr: `الاحتياج النظري ${programming.totals.theoreticalUnits} وحدة، الموجود ${programming.totals.existingUnits}، العجز ${programming.totals.deficitUnits} وحدة (${programming.totals.totalSurfaceNeededHa} هكتار).`,
      summaryFr: `Besoin théorique : ${programming.totals.theoreticalUnits} u. · Existant : ${programming.totals.existingUnits} u. · Déficit : ${programming.totals.deficitUnits} u. (${programming.totals.totalSurfaceNeededHa} ha).`,
      keyMetrics: [
        { label: 'Déficit', value: `${programming.totals.deficitUnits} unités` },
        { label: 'Foncier requis', value: `${programming.totals.totalSurfaceNeededHa} ha` },
      ],
    },
    {
      number: 7,
      titleAr: '7. الميزان العقاري وشغل الأراضي',
      titleFr: '7. Bilan foncier',
      summaryAr: `إجمالي المخصصات ${landBalance.sommeAffectationsM2.toLocaleString()} م² من أصل ${landBalance.superficieTotaleM2.toLocaleString()} م² (الفارق ${landBalance.ecartM2.toLocaleString()} م²).`,
      summaryFr: `Affectations : ${landBalance.sommeAffectationsM2.toLocaleString()} m² / ${landBalance.superficieTotaleM2.toLocaleString()} m² (écart : ${landBalance.ecartM2.toLocaleString()} m²).`,
      keyMetrics: [
        { label: 'Surface bâtie', value: `${landBalance.surfaceBatieM2.toLocaleString()} m²` },
        { label: 'Non bâtie', value: `${landBalance.surfaceNonBatieM2.toLocaleString()} m²` },
      ],
    },
    {
      number: 8,
      titleAr: '8. تحليل الكثافات والسكن',
      titleFr: '8. Densités & Logement',
      summaryAr: `الكثافة الإجمالية ${dBrute ?? 'Non défini'} ساكن/هـ، الصافية ${dNette ?? 'Non défini'} ساكن/هـ، الاحتياج السكني ${housing.besoinFuturTotal.toLocaleString()} مسكن.`,
      summaryFr: `Densité brute : ${dBrute ?? 'Non défini'} hab/ha · Nette : ${dNette ?? 'Non défini'} hab/ha · Besoin logements : ${housing.besoinFuturTotal.toLocaleString()}.`,
      keyMetrics: [
        { label: 'Densité brute', value: `${dBrute ?? 'Non défini'} hab/ha` },
        { label: 'Logements projetés', value: `${study.totalDwellings.toLocaleString()}` },
      ],
    },
    {
      number: 9,
      titleAr: '9. الشبكة الطرقية (Voirie)',
      titleFr: '9. Voirie',
      summaryAr: `إجمالي طول الشبكة ${roads.totalLengthKm} كم بمساحة ${roads.totalSurfaceHa} هكتار (${roads.roadToAreaRatioPct ?? 0}% من المساحة).`,
      summaryFr: `Linéaire total : ${roads.totalLengthKm} km · Surface : ${roads.totalSurfaceHa} ha (${roads.roadToAreaRatioPct ?? 0}%).`,
      keyMetrics: [
        { label: 'Densité viaire', value: `${roads.roadDensityKmKm2 ?? 'Non défini'} km/km²` },
        { label: 'Surface voirie', value: `${roads.totalSurfaceM2.toLocaleString()} m²` },
      ],
    },
    {
      number: 10,
      titleAr: '10. مواقف السيارات (Stationnement)',
      titleFr: '10. Stationnement',
      summaryAr:
        parking.totalPlacesNecessaires !== null
          ? `المواقف المطلوبة ${parking.totalPlacesNecessaires} موقف، الموجودة ${parking.totalPlacesExistantes}، العجز ${parking.deficitTotal}.`
          : 'قواعد المواقف محددة جزئياً أو "Non défini" في المرجع وتنتظر فرضيات المكتب.',
      summaryFr:
        parking.totalPlacesNecessaires !== null
          ? `${parking.totalPlacesNecessaires} places requises · ${parking.totalPlacesExistantes} existantes · déficit ${parking.deficitTotal}.`
          : 'Ratios en attente d’hypothèse bureau d’études (Non défini dans les 3 PDF).',
      keyMetrics: [
        { label: 'Places requises', value: `${parking.totalPlacesNecessaires ?? 'Non défini'}` },
        { label: 'Déficit', value: `${parking.deficitTotal ?? 'Non défini'}` },
      ],
    },
    {
      number: 11,
      titleAr: '11. المساحات الخضراء',
      titleFr: '11. Espaces verts',
      summaryAr: `المساحة الخضراء المبرمجة ${greenSpaces.superficieVerteProjetM2.toLocaleString()} م² (${greenSpaces.m2ParHabitantProjet} م²/ساكن مقابل ${greenSpaces.normeCneruM2ParHab} م²/ساكن في CNERU).`,
      summaryFr: `Surface verte : ${greenSpaces.superficieVerteProjetM2.toLocaleString()} m² (${greenSpaces.m2ParHabitantProjet} m²/hab. vs norme CNERU ${greenSpaces.normeCneruM2ParHab}).`,
      keyMetrics: [
        { label: 'Ratio projet', value: `${greenSpaces.m2ParHabitantProjet} m²/hab` },
        { label: 'Déficit CNERU', value: `${greenSpaces.deficitCneruM2.toLocaleString()} m²` },
      ],
    },
    {
      number: 12,
      titleAr: '12. سهولة الولوج ونطاقات التأثير',
      titleFr: '12. Accessibilité',
      summaryAr: `تغطية نطاق ${spatialCoverage.radiusM} م تبلغ ${spatialCoverage.coveragePct}% (${spatialCoverage.populationBienDesservie.toLocaleString()} مخدومون جيداً مقابل ${spatialCoverage.populationSousDesservie.toLocaleString()} غير مغطين).`,
      summaryFr: `Couverture (${spatialCoverage.radiusM} m) : ${spatialCoverage.coveragePct}% · Bien desservis : ${spatialCoverage.populationBienDesservie.toLocaleString()} · Sous-desservis : ${spatialCoverage.populationSousDesservie.toLocaleString()}.`,
      keyMetrics: [
        { label: 'Couverture', value: `${spatialCoverage.coveragePct}%` },
        { label: 'Sous-desservie', value: `${spatialCoverage.populationSousDesservie.toLocaleString()} hab` },
      ],
    },
    {
      number: 13,
      titleAr: '13. التحليل المكاني GeoAI ونظم المعلومات الجغرافية (EPIC)',
      titleFr: '13. Analyse spatiale GIS & GeoAI (30 indicateurs EPIC)',
      summaryAr: epicAnalysis
        ? `شبكة EPIC (${epicAnalysis.cells.length} خلية × ${epicAnalysis.cellSize} م): ${Math.round(epicAnalysis.classShares.High * 100)}% كثافة عالية، ${Math.round(epicAnalysis.classShares.Medium * 100)}% متوسطة، ${epicAnalysis.quality.buildings.kept} بناية نظيفة. تغطية نطاق ${spatialCoverage.radiusM} م تبلغ ${spatialCoverage.coveragePct}%.`
        : `تحليل التغطية على ${spatialCoverage.facilityCount} نقطة تجهيز و${spatialCoverage.roadNetworkLengthInZoneM} م طرق متقاطعة ضمن المرجع ${study.crs}.`,
      summaryFr: epicAnalysis
        ? `Grille EPIC (${epicAnalysis.cells.length} cellules × ${epicAnalysis.cellSize} m) : ${Math.round(epicAnalysis.classShares.High * 100)}% haute densité, ${epicAnalysis.quality.buildings.kept} bâtiments nettoyés, RF Kappa ${epicAnalysis.model.validation ? epicAnalysis.model.validation.kappa.toFixed(2) : 'N/A'}.`
        : `Analyse spatiale sur ${spatialCoverage.facilityCount} points d’équipements et ${spatialCoverage.roadNetworkLengthInZoneM} m de voirie (${study.crs}).`,
      keyMetrics: [
        {
          label: epicAnalysis ? 'Cellules EPIC' : 'Surface couverte',
          value: epicAnalysis
            ? `${epicAnalysis.cells.length} (${epicAnalysis.cellSize}m)`
            : `${spatialCoverage.coveredAreaM2.toLocaleString()} m²`,
        },
        {
          label: epicAnalysis?.model.validation ? 'RF Accuracy / Kappa' : 'Voirie incluse',
          value: epicAnalysis?.model.validation
            ? `${Math.round(epicAnalysis.model.validation.accuracy * 100)}% · κ=${epicAnalysis.model.validation.kappa.toFixed(2)}`
            : `${spatialCoverage.roadNetworkLengthInZoneM} m`,
        },
      ],
    },
    {
      number: 14,
      titleAr: '14. السيناريوهات الحضرية',
      titleFr: '14. Scénarios',
      summaryAr: `عدد السيناريوهات المدروسة: ${scenarios.rows.length} سيناريو (من الوضع الحالي إلى مقترح التهيئة).`,
      summaryFr: `${scenarios.rows.length} scénarios modélisés et évalués.`,
      keyMetrics: [
        { label: 'Scénarios', value: `${scenarios.rows.length}` },
        { label: 'Recommandé', value: scenarios.rows.find((r) => r.isRecommended)?.nameFr || '—' },
      ],
    },
    {
      number: 15,
      titleAr: '15. المقارنة والموازنة التنظيمية وجودة البيانات',
      titleFr: '15. Comparaison, Bilan réglementaire & Qualité Data',
      summaryAr: `${scenarios.recommendationReasonAr} | قواعد مطابقة: ${regulatory.filter((r) => r.status === 'conforme').length}/${regulatory.length} | اكتمال البيانات: ${dataLayer ? dataLayer.validated.completenessScorePct + '%' : `${dataQuality.length} تنبيه`}.`,
      summaryFr: `${scenarios.recommendationReasonFr} | Conformité : ${regulatory.filter((r) => r.status === 'conforme').length}/${regulatory.length} règles | Complétude data : ${dataLayer ? dataLayer.validated.completenessScorePct + '%' : `${dataQuality.length} alertes`}.`,
      keyMetrics: [
        { label: 'Conformes', value: `${regulatory.filter((r) => r.status === 'conforme').length}/${regulatory.length}` },
        {
          label: dataLayer ? 'Qualité Data' : 'Alertes qualité',
          value: dataLayer
            ? `${dataLayer.validated.completenessScorePct}% (${dataLayer.clean.buildingsDuplicatesRemoved} doublons retirés)`
            : `${dataQuality.length}`,
        },
      ],
    },
    {
      number: 16,
      titleAr: '16. التوصيات والقرارات الهندسية',
      titleFr: '16. Recommandations',
      summaryAr: recommendationsAr.join(' • '),
      summaryFr: recommendationsFr.join(' • '),
      keyMetrics: [
        { label: 'Recommandations', value: `${recommendationsAr.length}` },
      ],
    },
  ];

  return {
    generatedAt: new Date().toISOString(),
    studyTitle: study.title,
    studyRef: study.reference,
    officeName: settings.officeName,
    sections,
    recommendationsAr,
    recommendationsFr,
  };
}
