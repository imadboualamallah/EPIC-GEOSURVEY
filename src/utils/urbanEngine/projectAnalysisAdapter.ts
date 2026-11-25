/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Project Analysis Adapter:
 * Strict boundary decoupling EPIC Urban Analysis Engine from any Demo/Example/Default project.
 *
 * Flow:
 *   Current Project Data -> Data Adapter -> EPIC Urban Analysis Engine -> Results -> Current Project
 */

import {
  EpicAnalysisConfig,
  EpicAnalysisResult,
  EpicBuildingFeature,
  EpicDataAcquisitionReport,
  EpicGeoCollection,
  EpicSpectralStatus,
  GisLayer,
  UrbanDiagnosisSummary,
  UrbanStudy,
} from '../../types/index.ts';
import { extractExplicitLocalGisLayers } from './epicSourcesEngine.ts';
import { deriveUrbanDiagnosisFromEpic, runFullEpicPipeline } from './epicAnalysisEngine.ts';

export type ProjectAdapterErrorCode = 'NO_PROJECT' | 'NO_AOI' | 'NO_BUILDINGS' | 'NO_DATA';

export interface ProjectEpicInput {
  projectId: string | null | undefined;
  study?: UrbanStudy | null;
  aoi?: [number, number][] | null;
  layers: GisLayer[];
  uploadedData?: EpicGeoCollection | null;
}

export interface AdaptedEpicProjectData {
  ok: boolean;
  errorCode?: ProjectAdapterErrorCode;
  message?: string;
  projectId: string;
  aoiRing: [number, number][] | null;
  scopedLayers: GisLayer[];
  localCollection: EpicGeoCollection;
  hasExplicitBuildings: boolean;
}

/**
 * Validates and isolates strictly the current project's AOI and GIS layers.
 * Never reads another project's layers (layers without a matching studyId are excluded)
 * and never invents fallback AOIs or demo buildings.
 */
export function adaptProjectDataForEpic(input: ProjectEpicInput): AdaptedEpicProjectData {
  const projectId = (input.projectId || input.study?.id || '').trim();
  if (!projectId) {
    return {
      ok: false,
      errorCode: 'NO_PROJECT',
      message: 'No data available for this project.',
      projectId: '',
      aoiRing: null,
      scopedLayers: [],
      localCollection: { buildings: [], roads: [], amenities: [], green: [], water: [], rawCount: 0 },
      hasExplicitBuildings: false,
    };
  }

  // Strict per-project layer isolation
  const scopedLayers = input.layers.filter((l) => l.studyId === projectId);

  const syntheticStudyShell: UrbanStudy = input.study || {
    id: projectId,
    reference: projectId,
    title: projectId,
    studyAreaName: '',
    commune: '',
    wilaya: '',
    planningStage: 'pos_pau',
    grossAreaHa: 0,
    targetPopulation: 0,
    householdSize: 5,
    totalDwellings: 0,
    zoning: {
      residentialCollectiveM2: 0,
      residentialIndividualM2: 0,
      publicFacilitiesM2: 0,
      roadsCirculationM2: 0,
      greenSpacesParksM2: 0,
      commercialActivitiesM2: 0,
      undevelopedReserveM2: 0,
    },
    ratios: {
      cos: 0,
      ces: 0,
      grossDensityHabHa: 0,
      netDensityHabHa: 0,
      dwellingsPerHa: 0,
      greenSpacePerCapitaM2: 0,
    },
    crs: 'EPSG:4326',
    updatedAt: '',
  };

  const extracted = extractExplicitLocalGisLayers(syntheticStudyShell, scopedLayers);
  const resolvedAoi = input.aoi && input.aoi.length >= 4 ? input.aoi : extracted.aoiRing;

  if (!resolvedAoi || resolvedAoi.length < 4) {
    return {
      ok: false,
      errorCode: 'NO_AOI',
      message: 'Draw or import a study area to start the analysis.',
      projectId,
      aoiRing: null,
      scopedLayers,
      localCollection: extracted.data,
      hasExplicitBuildings: extracted.hasExplicitBuildings,
    };
  }

  return {
    ok: true,
    projectId,
    aoiRing: resolvedAoi,
    scopedLayers,
    localCollection: extracted.data,
    hasExplicitBuildings: extracted.hasExplicitBuildings,
  };
}

export interface RunUrbanAnalysisParams {
  projectId: string | null | undefined;
  study?: UrbanStudy | null;
  aoi: [number, number][] | null | undefined;
  layers: GisLayer[];
  uploadedData?: EpicGeoCollection | null;
  acquiredCollection?: EpicGeoCollection | null;
  extraBuildingSets?: Array<{ name: string; features: EpicBuildingFeature[] }>;
  baselineData?: EpicGeoCollection | null;
  spectralStatus?: EpicSpectralStatus;
  spectralSampler?: ((lon: number, lat: number) => { ndvi: number; ndbi: number } | null) | null;
  acquisitionReport?: EpicDataAcquisitionReport;
  analysisSettings: EpicAnalysisConfig;
}

export type RunUrbanAnalysisResponse =
  | {
      ok: false;
      errorCode: ProjectAdapterErrorCode;
      message: string;
    }
  | {
      ok: true;
      result: EpicAnalysisResult;
      diagnosis: UrbanDiagnosisSummary;
      warnings: string[];
    };

/**
 * Pure project-scoped Urban Analysis runner:
 * Receives project inputs exclusively as arguments, validates AOI & data readiness,
 * invokes the pure EPIC Urban Analysis Engine, and returns structured outputs.
 */
export function runUrbanAnalysis(params: RunUrbanAnalysisParams): RunUrbanAnalysisResponse {
  const adapted = adaptProjectDataForEpic({
    projectId: params.projectId,
    study: params.study,
    aoi: params.aoi,
    layers: params.layers,
    uploadedData: params.uploadedData,
  });

  if (!adapted.ok || !adapted.aoiRing) {
    return {
      ok: false,
      errorCode: adapted.errorCode || 'NO_AOI',
      message: adapted.message || 'Draw or import a study area to start the analysis.',
    };
  }

  const effectiveData: EpicGeoCollection =
    params.acquiredCollection ||
    (params.analysisSettings.sourceMode === 'uploaded_files' && params.uploadedData
      ? params.uploadedData
      : adapted.localCollection);

  const hasExtraBuildings = (params.extraBuildingSets?.length ?? 0) > 0;
  const hasAnyFeatures =
    effectiveData.buildings.length > 0 ||
    effectiveData.roads.length > 0 ||
    effectiveData.amenities.length > 0 ||
    effectiveData.green.length > 0 ||
    effectiveData.water.length > 0 ||
    hasExtraBuildings;

  if (!hasAnyFeatures && !params.acquisitionReport) {
    return {
      ok: false,
      errorCode: 'NO_DATA',
      message: 'No data available for this project.',
    };
  }

  const result = runFullEpicPipeline({
    aoiRing: adapted.aoiRing,
    data: effectiveData,
    config: params.analysisSettings,
    extraBuildingSets: params.extraBuildingSets,
    baselineData: params.baselineData,
    spectralStatus: params.spectralStatus,
    spectralSampler: params.spectralSampler,
    acquisitionReport: params.acquisitionReport,
  });

  const warnings = [...result.warnings];
  const buildingsFailed = params.acquisitionReport?.domains.buildings.status === 'failed';
  if (result.quality.buildings.kept === 0 && !buildingsFailed) {
    const msg = 'Building layer not loaded.';
    if (!warnings.includes(msg)) warnings.push(msg);
  }
  result.warnings = warnings;

  const diagnosis = deriveUrbanDiagnosisFromEpic(result);
  return {
    ok: true,
    result,
    diagnosis,
    warnings,
  };
}
