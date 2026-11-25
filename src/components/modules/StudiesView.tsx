/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Project overview: parent project information + its studies (workstreams).
 * Lets the user edit the study type, enabled modules, client and objectives.
 * Urban-only fields are shown ONLY when the study type needs them.
 */

import React, { useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { Client, Project, UrbanStudy } from '../../types/index.ts';
import { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  ALL_STUDY_MODULES,
  STUDY_MODULE_LABELS,
  STUDY_TYPES,
  StudyModuleId,
  StudyTypeId,
  getStudyType,
  resolveEnabledModules,
  studyRequiresInput,
} from '../../domain/studyTypes.ts';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';

interface Props {
  project: Project | null;
  studies: UrbanStudy[];
  activeStudy: UrbanStudy;
  clients: Client[];
  language: Language;
  onSaveStudy: (s: UrbanStudy) => Promise<void> | void;
  onSaveProject: (p: Project) => Promise<void> | void;
  onSelectStudyId: (id: string) => void;
  onAddStudy: () => void;
  onDeleteStudy: (id: string) => Promise<void> | void;
}

const input = 'w-full px-3 py-2 border border-slate-200 rounded-xl text-xs outline-none focus:border-blue-500 bg-white';
const label = 'block text-[11px] font-bold text-slate-600 mb-1';

export const StudiesView: React.FC<Props> = ({
  project,
  studies,
  activeStudy,
  clients,
  language,
  onSaveStudy,
  onSaveProject,
  onSelectStudyId,
  onAddStudy,
  onDeleteStudy,
}) => {
  const [draft, setDraft] = useState<UrbanStudy>(activeStudy);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => setDraft(activeStudy), [activeStudy]);

  const modules = resolveEnabledModules(draft);
  const needsProgramming = studyRequiresInput(draft, 'urban_programming');
  const needsArea = needsProgramming || studyRequiresInput(draft, 'site_area');
  const dirty = JSON.stringify(draft) !== JSON.stringify(activeStudy);

  const setType = (t: StudyTypeId) => setDraft({ ...draft, studyType: t, enabledModules: getStudyType(t).defaultModules });
  const toggle = (m: StudyModuleId) =>
    setDraft({ ...draft, enabledModules: modules.includes(m) ? modules.filter((x) => x !== m) : [...modules, m] });

  const save = async () => {
    const next: UrbanStudy = { ...draft };
    if (needsProgramming && !next.programmingConfig) {
      next.programmingConfig = {
        populationActuelle: next.targetPopulation || 0,
        tauxAccroissementPct: 0,
        horizonAnnees: 10,
        periodeReference: '',
        scenario: 'court_terme',
        tol: next.householdSize,
        cityClassOverride: 'auto',
        preferredSource: 'cneru_1995',
        aefTypology: 'auto',
        cemBase: 'auto',
        includeOutsideProgram: false,
      };
    }
    if (next.programmingConfig) {
      next.programmingConfig = { ...next.programmingConfig, populationActuelle: next.targetPopulation || 0, tol: next.householdSize };
    }
    await onSaveStudy(next);
    if (project && draft.clientId !== project.clientId && draft.clientId) {
      await onSaveProject({ ...project, clientId: draft.clientId });
    }
  };

  const client = clients.find((c) => c.id === (activeStudy.clientId || project?.clientId));

  return (
    <div className="space-y-5" data-testid="studies-view">
      <div className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[11px] font-bold text-slate-400 uppercase">{msg(language, 'المشروع', 'Projet', 'Project')}</div>
          <div className="text-sm font-black text-slate-900 truncate">
            {project ? `${project.reference} — ${project.title}` : msg(language, 'دراسة بدون مشروع أم', 'Étude sans projet parent', 'Study without parent project')}
          </div>
          <div className="text-xs text-slate-500">
            {client ? client.name : msg(language, 'بدون عميل', 'Sans client', 'No client')}
            {project?.location && project.location !== '—' ? ` · ${project.location}` : ''}
          </div>
        </div>
        <button type="button" onClick={onAddStudy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold shrink-0">
          <Plus className="w-4 h-4" /> {msg(language, 'دراسة جديدة', 'Nouvelle étude', 'New study')}
        </button>
      </div>

      {studies.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {studies.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => onSelectStudyId(s.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${s.id === activeStudy.id ? 'bg-blue-600 text-white border-blue-600' : 'bg-white border-slate-200 text-slate-700'}`}
            >
              {s.title} · {getStudyType(s.studyType).label[language]}
            </button>
          ))}
        </div>
      )}

      <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="md:col-span-2">
            <label className={label}>{msg(language, 'اسم الدراسة', 'Nom de l’étude', 'Study name')}</label>
            <input className={input} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
          </div>
          <div>
            <label className={label}>{msg(language, 'النوع', 'Type', 'Type')}</label>
            <select className={input} data-testid="study-type-select" value={draft.studyType || 'custom'} onChange={(e) => setType(e.target.value as StudyTypeId)}>
              {STUDY_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label[language]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div>
            <label className={label}>{msg(language, 'العميل', 'Client', 'Client')}</label>
            <select className={input} value={draft.clientId || ''} onChange={(e) => setDraft({ ...draft, clientId: e.target.value || undefined })}>
              <option value="">—</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>{msg(language, 'البلدية', 'Commune', 'Municipality')}</label>
            <input className={input} value={draft.commune} onChange={(e) => setDraft({ ...draft, commune: e.target.value })} />
          </div>
          <div>
            <label className={label}>{msg(language, 'الولاية', 'Wilaya', 'Province')}</label>
            <input className={input} value={draft.wilaya} onChange={(e) => setDraft({ ...draft, wilaya: e.target.value })} />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className={label}>{msg(language, 'الوصف', 'Description', 'Description')}</label>
            <textarea rows={2} className={input} value={draft.description || ''} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
          </div>
          <div>
            <label className={label}>{msg(language, 'الأهداف', 'Objectifs', 'Objectives')}</label>
            <textarea rows={2} className={input} value={draft.objectives || ''} onChange={(e) => setDraft({ ...draft, objectives: e.target.value })} />
          </div>
        </div>

        <div>
          <label className={label}>{msg(language, 'الوحدات المفعّلة', 'Modules activés', 'Enabled modules')}</label>
          <div className="flex flex-wrap gap-1.5">
            {ALL_STUDY_MODULES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => toggle(m)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border ${modules.includes(m) ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-600'}`}
              >
                {STUDY_MODULE_LABELS[m][language]}
              </button>
            ))}
          </div>
        </div>

        {(needsArea || needsProgramming) && (
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
            {needsArea && (
              <div>
                <label className={label}>{msg(language, 'المساحة (هكتار)', 'Superficie (ha)', 'Area (ha)')}</label>
                <input type="number" min="0" step="0.01" className={input} value={draft.grossAreaHa || ''} onChange={(e) => setDraft({ ...draft, grossAreaHa: Number(e.target.value) || 0 })} />
              </div>
            )}
            {needsProgramming && (
              <>
                <div>
                  <label className={label}>{msg(language, 'السكان الحاليون', 'Population actuelle', 'Current population')}</label>
                  <input type="number" min="0" className={input} value={draft.targetPopulation || ''} onChange={(e) => setDraft({ ...draft, targetPopulation: Number(e.target.value) || 0 })} />
                </div>
                <div>
                  <label className={label}>{msg(language, 'حجم الأسرة', 'Taille ménage', 'Household size')}</label>
                  <input type="number" min="0" step="0.01" className={input} value={draft.householdSize || ''} onChange={(e) => setDraft({ ...draft, householdSize: Number(e.target.value) || 0 })} />
                </div>
                <div>
                  <label className={label}>{msg(language, 'المساكن الموجودة', 'Logements existants', 'Existing dwellings')}</label>
                  <input
                    type="number"
                    min="0"
                    className={input}
                    value={draft.dssState?.logementsExistants || ''}
                    onChange={(e) => setDraft({ ...draft, dssState: { ...(draft.dssState || {}), logementsExistants: Number(e.target.value) || 0 } })}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {studyRequiresInput(draft, 'land_use_regulation') && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2" data-testid="study-zoning">
            <div className="text-[11px] font-bold text-slate-700">
              {msg(language, 'توزيع الأراضي (م²) — يُدخل من الدراسة، لا يُفترض', 'Répartition foncière (m²) — saisie d’étude, jamais supposée', 'Land allocation (m²) — entered from the study, never assumed')}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {(
                [
                  ['residentialCollectiveM2', msg(language, 'سكن جماعي', 'Habitat collectif', 'Collective housing')],
                  ['residentialIndividualM2', msg(language, 'سكن فردي', 'Habitat individuel', 'Individual housing')],
                  ['publicFacilitiesM2', msg(language, 'تجهيزات', 'Équipements', 'Facilities')],
                  ['roadsCirculationM2', msg(language, 'طرق', 'Voirie', 'Roads')],
                  ['greenSpacesParksM2', msg(language, 'مساحات خضراء', 'Espaces verts', 'Green spaces')],
                  ['commercialActivitiesM2', msg(language, 'أنشطة', 'Activités', 'Commercial')],
                  ['undevelopedReserveM2', msg(language, 'احتياط', 'Réserve', 'Reserve')],
                ] as Array<[keyof UrbanStudy['zoning'], string]>
              ).map(([k, lbl]) => (
                <div key={k}>
                  <label className={label}>{lbl}</label>
                  <input type="number" min="0" className={input} value={draft.zoning[k] || ''} onChange={(e) => setDraft({ ...draft, zoning: { ...draft.zoning, [k]: Number(e.target.value) || 0 } })} />
                </div>
              ))}
              <div>
                <label className={label}>CES</label>
                <input type="number" min="0" step="0.01" className={input} value={draft.ratios.ces || ''} onChange={(e) => setDraft({ ...draft, ratios: { ...draft.ratios, ces: Number(e.target.value) || 0 } })} />
              </div>
              <div>
                <label className={label}>COS</label>
                <input type="number" min="0" step="0.01" className={input} value={draft.ratios.cos || ''} onChange={(e) => setDraft({ ...draft, ratios: { ...draft.ratios, cos: Number(e.target.value) || 0 } })} />
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between pt-2 border-t border-slate-100">
          <button type="button" onClick={() => setDeleting(true)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-600 text-xs font-bold">
            <Trash2 className="w-4 h-4" /> {msg(language, 'حذف الدراسة', 'Supprimer l’étude', 'Delete study')}
          </button>
          <button type="button" data-testid="study-save" disabled={!dirty} onClick={save} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold disabled:opacity-40">
            <Save className="w-4 h-4" /> {msg(language, 'حفظ', 'Enregistrer', 'Save')}
          </button>
        </div>
      </div>

      <ConfirmDialog
        isOpen={deleting}
        language={language}
        message={msg(
          language,
          'حذف هذه الدراسة وطبقاتها وتحليلها؟ يبقى المشروع الأم وكمياته ووثائقه.',
          'Supprimer cette étude, ses couches et son analyse ? Le projet parent, ses métrés et documents sont conservés.',
          'Delete this study, its layers and analysis? The parent project, its BOQ and documents are kept.'
        )}
        onConfirm={async () => {
          await onDeleteStudy(activeStudy.id);
          setDeleting(false);
        }}
        onCancel={() => setDeleting(false)}
      />
    </div>
  );
};
