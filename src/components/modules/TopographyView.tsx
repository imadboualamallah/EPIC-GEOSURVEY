/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Topography workspace: GNSS (RINEX → RTKLIB → QC), survey points & terrain
 * (TIN/DEM, contours, profiles, cross-sections, volumes) and topographic calculations.
 */

import React, { useState } from 'react';
import type {
  GnssSession,
  OfficeSettings,
  Parcel,
  Project,
  SavedTerrainAnalysis,
  SurveyMission,
  TerrainModelItem,
  UrbanStudy,
} from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { GnssRtkView } from './GnssRtkView.tsx';
import { TerrainAnalysisView } from './TerrainAnalysisView.tsx';
import { TopoCalculationsView } from './TopoCalculationsView.tsx';

type Sub = 'terrain' | 'gnss' | 'calc';

export const TopographyView: React.FC<{
  project: Project | null;
  study: UrbanStudy;
  projects: Project[];
  missions: SurveyMission[];
  sessions: GnssSession[];
  parcels: Parcel[];
  savedTerrainAnalyses: SavedTerrainAnalysis[];
  settings: OfficeSettings;
  language: Language;
  onSaveSession: (s: GnssSession) => Promise<void> | void;
  onDeleteSession: (id: string) => Promise<void> | void;
  onSaveParcel: (p: Parcel) => Promise<void> | void;
  onSaveTerrainAnalysis: (a: SavedTerrainAnalysis) => Promise<void> | void;
  onSaveTerrainModel: (m: TerrainModelItem) => Promise<void> | void;
  onOpenSettings: () => void;
}> = (p) => {
  const [sub, setSub] = useState<Sub>('terrain');
  const projectId = p.project?.id || p.study.projectId || '';
  const projectSessions = p.sessions.filter((s) => !projectId || s.projectId === projectId);
  const projectAnalyses = p.savedTerrainAnalyses.filter((a) => !projectId || a.projectId === projectId);

  const tabs: Array<{ id: Sub; label: string }> = [
    { id: 'terrain', label: msg(p.language, 'نقاط الرفع والتضاريس', 'Points levés & terrain', 'Survey points & terrain') },
    { id: 'gnss', label: msg(p.language, 'GNSS (RTK / PPK)', 'GNSS (RTK / PPK)', 'GNSS (RTK / PPK)') },
    { id: 'calc', label: msg(p.language, 'الحسابات الطبوغرافية', 'Calculs topographiques', 'Topographic calculations') },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 bg-white p-1.5 rounded-2xl border border-slate-200 w-fit">
        {tabs.map((t) => (
          <button key={t.id} type="button" data-testid={`topo-tab-${t.id}`} onClick={() => setSub(t.id)} className={`px-4 py-2 rounded-xl text-xs font-bold ${sub === t.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
            {t.label}
          </button>
        ))}
      </div>

      {sub === 'terrain' && (
        <TerrainAnalysisView
          language={p.language}
          projects={p.projects}
          parcels={p.parcels}
          gnssSessions={projectSessions}
          activeEpochs={[]}
          activeCrs={projectSessions[0]?.crs || 'EPSG:3055_NORD'}
          activeSessionTitle=""
          activeProjectId={projectId}
          savedAnalyses={projectAnalyses}
          onSaveTerrainAnalysis={p.onSaveTerrainAnalysis}
          onSaveTerrainModel={p.onSaveTerrainModel}
        />
      )}
      {sub === 'gnss' && (
        <GnssRtkView
          projects={p.projects}
          missions={p.missions}
          sessions={projectSessions}
          parcels={p.parcels}
          savedTerrainAnalyses={projectAnalyses}
          settings={p.settings}
          language={p.language}
          onSaveSession={p.onSaveSession}
          onDeleteSession={p.onDeleteSession}
          onSaveParcel={p.onSaveParcel}
          onSaveTerrainAnalysis={p.onSaveTerrainAnalysis}
          onSaveTerrainModel={p.onSaveTerrainModel}
          onOpenSettings={p.onOpenSettings}
        />
      )}
      {sub === 'calc' && <TopoCalculationsView language={p.language} />}
    </div>
  );
};
