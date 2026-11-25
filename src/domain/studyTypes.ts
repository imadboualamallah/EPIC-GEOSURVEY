/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Study Type Registry
 * -------------------
 * Single source of truth describing which professional modules and which
 * input groups are relevant for each kind of Project / Study.
 *
 * A study NEVER implicitly requires population, households, CES/COS or
 * residential programming unless its type declares the `urban_programming`
 * input group (or the user enables it manually for a custom study).
 */

import type { Language } from '../i18n/translations.ts';

/** Professional modules that can be enabled on a study. */
export type StudyModuleId =
  | 'epic_analysis'
  | 'diagnosis'
  | 'programming'
  | 'urban_dss'
  | 'site_suitability'
  | 'topography'
  | 'vrd'
  | 'boq'
  | 'construction'
  | 'drone'
  | 'digital_twin'
  | 'ai_design'
  | 'parcels'
  | 'documents';

/** Groups of inputs a study type may require. */
export type StudyInputGroup =
  | 'urban_programming' // population, household size, housing, growth, horizon
  | 'land_use_regulation' // CES / COS / zoning allocations
  | 'site_area' // gross area
  | 'survey' // CRS, survey control
  | 'construction'; // schedule, contract

export type StudyTypeId =
  | 'residential_neighborhood'
  | 'public_park'
  | 'green_space'
  | 'urban_study'
  | 'urban_master_plan'
  | 'site_planning'
  | 'public_facility'
  | 'road_project'
  | 'vrd_project'
  | 'topographic_survey'
  | 'construction_project'
  | 'infrastructure_project'
  | 'environmental_study'
  | 'custom';

export interface StudyTypeSpec {
  id: StudyTypeId;
  label: Record<Language, string>;
  /** Modules enabled by default when this type is created. */
  defaultModules: StudyModuleId[];
  /** Input groups that are relevant (others are hidden / not requested). */
  inputGroups: StudyInputGroup[];
}

export const ALL_STUDY_MODULES: StudyModuleId[] = [
  'epic_analysis',
  'diagnosis',
  'programming',
  'urban_dss',
  'site_suitability',
  'topography',
  'vrd',
  'boq',
  'construction',
  'drone',
  'digital_twin',
  'ai_design',
  'parcels',
  'documents',
];

export const STUDY_MODULE_LABELS: Record<StudyModuleId, Record<Language, string>> = {
  epic_analysis: { ar: 'تحليل EPIC (GIS)', fr: 'Analyse EPIC (SIG)', en: 'EPIC Analysis (GIS)' },
  diagnosis: { ar: 'التشخيص العمراني', fr: 'Diagnostic urbain', en: 'Urban Diagnosis' },
  programming: { ar: 'البرمجة العمرانية', fr: 'Programmation urbaine', en: 'Urban Programming' },
  urban_dss: { ar: 'دعم القرار والسيناريوهات', fr: 'Aide à la décision & scénarios', en: 'Decision Support & Scenarios' },
  site_suitability: { ar: 'ملاءمة المواقع', fr: 'Aptitude des sites', en: 'Site Suitability' },
  topography: { ar: 'الطبوغرافيا و GNSS', fr: 'Topographie & GNSS', en: 'Topography & GNSS' },
  vrd: { ar: 'الطرق والشبكات VRD', fr: 'VRD', en: 'VRD (Roads & Networks)' },
  boq: { ar: 'الكميات والتكلفة BOQ', fr: 'Métré & coûts (BOQ)', en: 'BOQ & Cost' },
  construction: { ar: 'متابعة الورشة', fr: 'Suivi de chantier', en: 'Construction Monitoring' },
  drone: { ar: 'الدرون و 3D', fr: 'Drone & 3D', en: 'Drone & 3D' },
  digital_twin: { ar: 'التوأم الرقمي', fr: 'Jumeau numérique', en: 'Digital Twin' },
  ai_design: { ar: 'التصميم بمساعدة AI', fr: 'Conception assistée AI', en: 'AI-assisted Design' },
  parcels: { ar: 'القطع العقارية', fr: 'Parcelles', en: 'Parcels' },
  documents: { ar: 'مركز الوثائق', fr: 'Centre documentaire', en: 'Document Center' },
};

const L = (ar: string, fr: string, en: string): Record<Language, string> => ({ ar, fr, en });

export const STUDY_TYPES: StudyTypeSpec[] = [
  {
    id: 'residential_neighborhood',
    label: L('حي سكني', 'Quartier résidentiel', 'Residential neighborhood'),
    defaultModules: ['epic_analysis', 'diagnosis', 'programming', 'urban_dss', 'site_suitability', 'topography', 'vrd', 'boq', 'ai_design', 'documents'],
    inputGroups: ['urban_programming', 'land_use_regulation', 'site_area'],
  },
  {
    id: 'urban_master_plan',
    label: L('مخطط عمراني (PDAU / POS)', 'Plan d’urbanisme (PDAU / POS)', 'Urban master plan (PDAU / POS)'),
    defaultModules: ['epic_analysis', 'diagnosis', 'programming', 'urban_dss', 'site_suitability', 'parcels', 'ai_design', 'documents'],
    inputGroups: ['urban_programming', 'land_use_regulation', 'site_area'],
  },
  {
    id: 'urban_study',
    label: L('دراسة عمرانية', 'Étude urbaine', 'Urban study'),
    defaultModules: ['epic_analysis', 'diagnosis', 'programming', 'site_suitability', 'documents'],
    inputGroups: ['urban_programming', 'site_area'],
  },
  {
    id: 'public_park',
    label: L('تهيئة حديقة عمومية', 'Aménagement de parc public', 'Public park'),
    defaultModules: ['epic_analysis', 'topography', 'vrd', 'boq', 'documents'],
    inputGroups: ['site_area', 'survey'],
  },
  {
    id: 'green_space',
    label: L('تهيئة مساحة خضراء', 'Aménagement d’espace vert', 'Green space'),
    defaultModules: ['epic_analysis', 'topography', 'boq', 'documents'],
    inputGroups: ['site_area', 'survey'],
  },
  {
    id: 'site_planning',
    label: L('دراسة موقع / تهيئة', 'Étude de site / aménagement', 'Site planning'),
    defaultModules: ['epic_analysis', 'site_suitability', 'topography', 'vrd', 'boq', 'ai_design', 'documents'],
    inputGroups: ['site_area', 'survey'],
  },
  {
    id: 'public_facility',
    label: L('تجهيز عمومي', 'Équipement public', 'Public facility'),
    defaultModules: ['epic_analysis', 'site_suitability', 'topography', 'vrd', 'boq', 'construction', 'documents'],
    inputGroups: ['site_area', 'survey'],
  },
  {
    id: 'road_project',
    label: L('مشروع طريق', 'Projet routier', 'Road project'),
    defaultModules: ['topography', 'vrd', 'boq', 'construction', 'documents'],
    inputGroups: ['survey', 'construction'],
  },
  {
    id: 'vrd_project',
    label: L('دراسة VRD', 'Étude VRD', 'VRD study'),
    defaultModules: ['topography', 'vrd', 'boq', 'documents'],
    inputGroups: ['survey'],
  },
  {
    id: 'topographic_survey',
    label: L('رفع طبوغرافي', 'Levé topographique', 'Topographic survey'),
    defaultModules: ['topography', 'parcels', 'drone', 'documents'],
    inputGroups: ['survey'],
  },
  {
    id: 'construction_project',
    label: L('مشروع إنجاز / ورشة', 'Projet de construction', 'Construction project'),
    defaultModules: ['construction', 'boq', 'topography', 'drone', 'digital_twin', 'documents'],
    inputGroups: ['construction', 'survey'],
  },
  {
    id: 'infrastructure_project',
    label: L('مشروع بنية تحتية', 'Projet d’infrastructure', 'Infrastructure project'),
    defaultModules: ['topography', 'vrd', 'boq', 'construction', 'drone', 'digital_twin', 'documents'],
    inputGroups: ['survey', 'construction'],
  },
  {
    id: 'environmental_study',
    label: L('دراسة بيئية', 'Étude environnementale', 'Environmental study'),
    defaultModules: ['epic_analysis', 'diagnosis', 'topography', 'documents'],
    inputGroups: ['site_area'],
  },
  {
    id: 'custom',
    label: L('دراسة مخصصة', 'Étude personnalisée', 'Custom study'),
    defaultModules: ['documents'],
    inputGroups: [],
  },
];

const BY_ID = new Map(STUDY_TYPES.map((t) => [t.id, t]));

export function getStudyType(id: StudyTypeId | undefined | null): StudyTypeSpec {
  return (id && BY_ID.get(id)) || BY_ID.get('custom')!;
}

/**
 * Legacy studies were created with `planningStage` only (all urban).
 * Map them to a study type without inventing anything.
 */
export function inferStudyTypeFromLegacy(planningStage?: string): StudyTypeId {
  switch (planningStage) {
    case 'pos_pau':
      return 'urban_master_plan';
    case 'lotissement_zac':
      return 'residential_neighborhood';
    case 'diagnostic':
    case 'renovation_urbaine':
      return 'urban_study';
    case 'etude_impact':
      return 'environmental_study';
    default:
      return 'custom';
  }
}

/** Modules effectively enabled on a study (explicit list wins over type defaults). */
export function resolveEnabledModules(study: {
  studyType?: StudyTypeId;
  enabledModules?: StudyModuleId[];
  planningStage?: string;
} | null | undefined): StudyModuleId[] {
  if (!study) return [];
  if (Array.isArray(study.enabledModules) && study.enabledModules.length > 0) return study.enabledModules;
  const typeId = study.studyType || inferStudyTypeFromLegacy(study.planningStage);
  return getStudyType(typeId).defaultModules;
}

export function studyRequiresInput(
  study: { studyType?: StudyTypeId; planningStage?: string; enabledModules?: StudyModuleId[] } | null | undefined,
  group: StudyInputGroup
): boolean {
  if (!study) return false;
  const typeId = study.studyType || inferStudyTypeFromLegacy(study.planningStage);
  if (getStudyType(typeId).inputGroups.includes(group)) return true;
  // A custom study that explicitly enabled programming needs programming inputs.
  if (group === 'urban_programming') {
    return resolveEnabledModules(study).includes('programming');
  }
  return false;
}
