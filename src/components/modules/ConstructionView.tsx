/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Construction planning workspace (EPIC-GEOSURVEY). Workflow adapted from Open Planner Studio
 * (LGPL-3.0, see OPEN_PLANNER_INTEGRATION.md): WBS → tasks → dependencies → Gantt/CPM → baseline →
 * progress (validated quantities) → variance → resources/levelling → calendars → reports → interop.
 * All dates/floats come from the deterministic engine in utils/scheduling.
 */

import React, { useMemo, useState } from 'react';
import { Plus, Flag, Diamond, FolderTree, Indent, Outdent, ArrowUp, ArrowDown, Download, Upload, FileText, ZoomIn, ZoomOut, AlertTriangle } from 'lucide-react';
import type {
  Client,
  ConstructionSettings,
  ConstructionTask,
  DailySiteReport,
  DocumentRecord,
  Equipment,
  OfficeSettings,
  QuantityTakeoffItem,
  ScheduleResource,
  SiteIssue,
  Staff,
  UrbanStudy,
  WorkCalendar,
} from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import {
  computeCpmSchedule,
  computeProgress,
  computeScheduleHealth,
  computeResourceLoading,
  levelResources,
  captureBaseline,
  taskDependencies,
  WorkCalendarEngine,
  SEVEN_DAY_CALENDAR,
  exportScheduleCsv,
  exportMsProjectXml,
  exportP6Xml,
  exportIfc43,
  importScheduleCsv,
  importMsProjectXml,
  importP6Xml,
  importIfc43,
  buildScheduleReportHtml,
  ReportKind,
  ImportResult,
  ScheduleInput,
} from '../../utils/scheduling/index.ts';
import { ScheduleGantt, GanttEdit } from '../construction/ScheduleGantt.tsx';
import { TaskEditor } from '../construction/TaskEditor.tsx';
import { ResourcesPanel } from '../construction/ResourcesPanel.tsx';
import { CalendarsPanel } from '../construction/CalendarsPanel.tsx';
import { SiteRecordsPanel } from '../construction/SiteRecordsPanel.tsx';
import { AiAssistPanel } from './AiAssistPanel.tsx';

type Tab = 'schedule' | 'progress' | 'resources' | 'calendars' | 'daily' | 'issues' | 'reports';

interface Props {
  projectId: string;
  projectTitle: string;
  study: UrbanStudy;
  tasks: ConstructionTask[];
  reports: DailySiteReport[];
  issues: SiteIssue[];
  settingsRecord: ConstructionSettings | null;
  boqItems: QuantityTakeoffItem[];
  documents: DocumentRecord[];
  clients: Client[];
  staff: Staff[];
  equipment: Equipment[];
  officeSettings: OfficeSettings;
  language: Language;
  onSaveTask: (t: ConstructionTask) => Promise<void> | void;
  onSaveTasks: (t: ConstructionTask[]) => Promise<void> | void;
  onDeleteTask: (id: string) => Promise<void> | void;
  onSaveReport: (r: DailySiteReport) => Promise<void> | void;
  onDeleteReport: (id: string) => Promise<void> | void;
  onSaveIssue: (i: SiteIssue) => Promise<void> | void;
  onDeleteIssue: (id: string) => Promise<void> | void;
  onSaveSettings: (s: ConstructionSettings) => Promise<void> | void;
  onSaveBoqItems: (i: QuantityTakeoffItem[]) => Promise<void> | void;
}

const ISSUE_TEXT: Record<string, { ar: string; fr: string; en: string }> = {
  CYCLE: { ar: 'حلقة في العلاقات', fr: 'Boucle dans les liens', en: 'Dependency loop' },
  WBS_CYCLE: { ar: 'حلقة في هيكل WBS', fr: 'Boucle dans la WBS', en: 'WBS loop' },
  UNKNOWN_PREDECESSOR: { ar: 'سابق غير موجود', fr: 'Prédécesseur inconnu', en: 'Unknown predecessor' },
  SUMMARY_LINK_IGNORED: { ar: 'علاقة على نشاط تلخيصي تُهمل — اربط الأنشطة الفرعية', fr: 'Lien sur une tâche récapitulative ignoré — liez les tâches détaillées', en: 'Link on a summary ignored — link the detailed tasks' },
  UNKNOWN_CALENDAR: { ar: 'تقويم غير موجود', fr: 'Calendrier inconnu', en: 'Unknown calendar' },
  ACTUAL_FINISH_BEFORE_START: { ar: 'نهاية فعلية قبل البداية', fr: 'Fin réelle avant le début', en: 'Actual finish before start' },
  ACTUAL_AFTER_STATUS_DATE: { ar: 'تاريخ فعلي بعد تاريخ الحالة', fr: 'Date réelle après la date d’état', en: 'Actual date after the status date' },
  NO_PROJECT_START: { ar: 'حدد تاريخ الانطلاق', fr: 'Définissez la date de démarrage', en: 'Set the project start date' },
};

const download = (content: string, name: string, type: string) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

export const ConstructionView: React.FC<Props> = (p) => {
  const L = p.language;
  const [tab, setTab] = useState<Tab>('schedule');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dayWidth, setDayWidth] = useState(16);
  const [notice, setNotice] = useState('');
  const [importPreview, setImportPreview] = useState<(ImportResult & { fileName: string }) | null>(null);
  const [reportKinds, setReportKinds] = useState<Set<ReportKind>>(new Set(['gantt', 'critical', 'progress', 'variance', 'milestones', 'resources', 'health']));

  const settings: ConstructionSettings = p.settingsRecord || { projectId: p.projectId, projectStartDate: '' };
  const calendars = settings.calendars || [];
  const resources = settings.resources || [];
  const saveSettings = (patch: Partial<ConstructionSettings>) => p.onSaveSettings({ ...settings, ...patch, projectId: p.projectId });

  const input: ScheduleInput = useMemo(
    () => ({ tasks: p.tasks, projectStart: settings.projectStartDate, statusDate: settings.statusDate, calendars, defaultCalendarId: settings.defaultCalendarId }),
    [p.tasks, settings.projectStartDate, settings.statusDate, calendars, settings.defaultCalendarId]
  );
  const schedule = useMemo(() => computeCpmSchedule(input), [input]);
  const progress = useMemo(
    () => (schedule.ok && settings.statusDate ? computeProgress({ input, schedule, boqItems: p.boqItems, reports: p.reports, statusDate: settings.statusDate }) : null),
    [schedule, input, p.boqItems, p.reports, settings.statusDate]
  );
  const health = useMemo(() => (schedule.ok ? computeScheduleHealth(input, schedule) : []), [schedule, input]);
  const loading = useMemo(() => (schedule.ok ? computeResourceLoading(input, schedule, resources) : []), [schedule, input, resources]);
  const calEngines = useMemo(() => {
    const m = new Map<string, WorkCalendarEngine>();
    for (const c of calendars) {
      try {
        m.set(c.id, new WorkCalendarEngine(c));
      } catch {
        /* calendar without working day */
      }
    }
    return m;
  }, [calendars]);
  const calendarFor = (t: ConstructionTask) => calEngines.get(t.calendarId || settings.defaultCalendarId || '') || calEngines.get(settings.defaultCalendarId || '') || new WorkCalendarEngine(SEVEN_DAY_CALENDAR);

  const isSummary = (id: string) => (schedule.childrenOf.get(id) || []).length > 0 || !!p.tasks.find((t) => t.id === id)?.wbsGroup;
  const siblingsOf = (parentId: string | undefined) => p.tasks.filter((t) => (t.parentId || undefined) === parentId).sort((a, b) => (a.sortIndex ?? 0) - (b.sortIndex ?? 0));

  // ---------- task operations ----------
  const nextCode = () => {
    const nums = p.tasks.map((t) => Number(/^A(\d+)$/.exec(t.code)?.[1] || 0));
    return `A${String((Math.max(0, ...nums) + 10)).padStart(3, '0')}`;
  };
  const addTask = async (kind: 'task' | 'milestone' | 'summary') => {
    const sel = selectedId ? p.tasks.find((t) => t.id === selectedId) : null;
    const parentId = sel ? (isSummary(sel.id) ? sel.id : sel.parentId) : undefined;
    const sib = siblingsOf(parentId);
    const t: ConstructionTask = {
      id: `task_${Date.now()}`,
      projectId: p.projectId,
      studyId: p.study.id,
      code: nextCode(),
      name: kind === 'summary' ? msg(L, 'مرحلة جديدة', 'Nouvelle phase', 'New phase') : kind === 'milestone' ? msg(L, 'مرحلة إنجاز', 'Jalon', 'Milestone') : msg(L, 'نشاط جديد', 'Nouvelle activité', 'New activity'),
      parentId,
      sortIndex: sib.length ? Math.max(...sib.map((s) => s.sortIndex ?? 0)) + 1 : 0,
      durationDays: kind === 'milestone' ? 0 : kind === 'summary' ? 0 : 5,
      isMilestone: kind === 'milestone',
      wbsGroup: kind === 'summary' || undefined,
      predecessorIds: [],
      dependencies: [],
      status: 'not_started',
      boqItemIds: [],
    };
    await p.onSaveTask(t);
    setSelectedId(t.id);
    setEditingId(t.id);
  };

  const indent = async () => {
    const t = p.tasks.find((x) => x.id === selectedId);
    if (!t) return;
    const sib = siblingsOf(t.parentId);
    const idx = sib.findIndex((s) => s.id === t.id);
    const prev = sib[idx - 1];
    if (!prev || prev.isMilestone) return;
    // the new parent becomes a summary: links on it would be ignored, move them to the child list warning-free
    const prevKids = siblingsOf(prev.id);
    await p.onSaveTasks([{ ...t, parentId: prev.id, sortIndex: prevKids.length ? Math.max(...prevKids.map((k) => k.sortIndex ?? 0)) + 1 : 0 }]);
  };
  const outdent = async () => {
    const t = p.tasks.find((x) => x.id === selectedId);
    if (!t || !t.parentId) return;
    const parent = p.tasks.find((x) => x.id === t.parentId)!;
    const sib = siblingsOf(parent.parentId);
    const updates = sib.filter((s) => (s.sortIndex ?? 0) > (parent.sortIndex ?? 0)).map((s) => ({ ...s, sortIndex: (s.sortIndex ?? 0) + 1 }));
    await p.onSaveTasks([...updates, { ...t, parentId: parent.parentId, sortIndex: (parent.sortIndex ?? 0) + 1 }]);
  };
  const moveRow = async (dir: -1 | 1) => {
    const t = p.tasks.find((x) => x.id === selectedId);
    if (!t) return;
    const sib = siblingsOf(t.parentId);
    const idx = sib.findIndex((s) => s.id === t.id);
    const other = sib[idx + dir];
    if (!other) return;
    const normalized = sib.map((s, i) => ({ ...s, sortIndex: i }));
    normalized[idx].sortIndex = idx + dir;
    normalized[idx + dir].sortIndex = idx;
    await p.onSaveTasks(normalized);
  };

  const wouldCycle = (tasks: ConstructionTask[]) => {
    const r = computeCpmSchedule({ ...input, tasks });
    return !r.ok && r.errors.some((e) => e.code === 'CYCLE' || e.code === 'WBS_CYCLE');
  };

  const saveTask = async (t: ConstructionTask) => {
    const next = p.tasks.map((x) => (x.id === t.id ? t : x));
    if (wouldCycle(next)) {
      setNotice(msg(L, 'رُفض: هذا التعديل يُنشئ حلقة.', 'Refusé : cette modification crée une boucle.', 'Rejected: this change creates a loop.'));
      return;
    }
    setNotice('');
    await p.onSaveTask(t);
    setEditingId(null);
  };

  const deleteTask = async (id: string) => {
    const subtree = new Set<string>([id]);
    let grew = true;
    while (grew) {
      grew = false;
      for (const t of p.tasks) if (t.parentId && subtree.has(t.parentId) && !subtree.has(t.id)) (subtree.add(t.id), (grew = true));
    }
    if (!window.confirm(msg(L, `حذف ${subtree.size} نشاط/أنشطة؟`, `Supprimer ${subtree.size} activité(s) ?`, `Delete ${subtree.size} activit(y/ies)?`))) return;
    const cleaned = p.tasks
      .filter((t) => !subtree.has(t.id) && taskDependencies(t).some((d) => subtree.has(d.predecessorId)))
      .map((t) => ({ ...t, dependencies: taskDependencies(t).filter((d) => !subtree.has(d.predecessorId)), predecessorIds: [] }));
    if (cleaned.length) await p.onSaveTasks(cleaned);
    for (const tid of subtree) await p.onDeleteTask(tid);
    setEditingId(null);
    setSelectedId(null);
  };

  const onGanttEdit = async (e: GanttEdit) => {
    const t = p.tasks.find((x) => x.id === e.taskId);
    if (!t) return;
    const cal = calendarFor(t);
    if (e.kind === 'move' && e.newStart) {
      const start = cal.nextWorkday(e.newStart);
      await p.onSaveTask({ ...t, plannedStartConstraint: start });
      const s = computeCpmSchedule({ ...input, tasks: p.tasks.map((x) => (x.id === t.id ? { ...t, plannedStartConstraint: start } : x)) }).tasks.get(t.id);
      if (s && s.es !== start) setNotice(msg(L, 'العلاقات تمنع البدء قبل ', 'La logique empêche un début avant le ', 'Logic prevents a start before ') + s.es);
      else setNotice('');
    }
    if (e.kind === 'resize' && e.newFinish) {
      const s = schedule.tasks.get(t.id)!;
      const dur = Math.max(1, cal.countWorkdaysInclusive(s.es, e.newFinish));
      await p.onSaveTask({ ...t, durationDays: dur, isMilestone: false });
    }
    if (e.kind === 'link' && e.targetId) {
      const target = p.tasks.find((x) => x.id === e.targetId)!;
      if (isSummary(target.id) || isSummary(t.id)) {
        setNotice(msg(L, 'اربط الأنشطة التفصيلية وليس الملخصات.', 'Liez les activités détaillées, pas les récapitulatives.', 'Link detailed activities, not summaries.'));
        return;
      }
      const deps = taskDependencies(target);
      if (deps.some((d) => d.predecessorId === t.id)) return;
      const updated = { ...target, dependencies: [...deps, { predecessorId: t.id, type: 'FS' as const, lagDays: 0 }], predecessorIds: [] };
      if (wouldCycle(p.tasks.map((x) => (x.id === target.id ? updated : x)))) {
        setNotice(msg(L, 'رُفض: العلاقة تُنشئ حلقة.', 'Refusé : le lien crée une boucle.', 'Rejected: the link creates a loop.'));
        return;
      }
      setNotice('');
      await p.onSaveTask(updated);
    }
  };

  const setBaseline = async () => {
    if (!schedule.ok) return;
    if (p.tasks.some((t) => t.baselineFinish) && !window.confirm(msg(L, 'استبدال المرجع الحالي؟', 'Remplacer la référence actuelle ?', 'Replace the current baseline?'))) return;
    await p.onSaveTasks(captureBaseline(p.tasks, schedule));
    await saveSettings({ baselineCapturedAt: new Date().toISOString() });
  };

  // ---------- interop ----------
  const actualPct = useMemo(() => new Map(progress?.rows.map((r) => [r.taskId, r.actualPct]) || []), [progress]);
  const ctx = () => ({
    projectName: p.projectTitle,
    projectStart: settings.projectStartDate,
    statusDate: settings.statusDate,
    tasks: p.tasks,
    schedule,
    calendar: calEngines.get(settings.defaultCalendarId || '')?.cal || SEVEN_DAY_CALENDAR,
    resources,
    actualPct,
  });
  const fileBase = p.projectTitle.replace(/[^\w-]+/g, '_') || 'schedule';
  const doExport = (fmt: 'csv' | 'msp' | 'p6' | 'ifc') => {
    if (!schedule.ok) return;
    if (fmt === 'csv') download(exportScheduleCsv(ctx()), `${fileBase}.csv`, 'text/csv');
    if (fmt === 'msp') download(exportMsProjectXml(ctx()), `${fileBase}_msproject.xml`, 'application/xml');
    if (fmt === 'p6') download(exportP6Xml(ctx()), `${fileBase}_p6.xml`, 'application/xml');
    if (fmt === 'ifc') download(exportIfc43(ctx()), `${fileBase}.ifc`, 'application/x-step');
  };
  const onImportFile = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const lower = file.name.toLowerCase();
    let r: ImportResult;
    if (lower.endsWith('.csv')) r = importScheduleCsv(text, p.projectId, p.study.id);
    else if (lower.endsWith('.ifc')) r = importIfc43(text, p.projectId, p.study.id);
    else if (/APIBusinessObjects/.test(text)) r = importP6Xml(text, p.projectId, p.study.id);
    else r = importMsProjectXml(text, p.projectId, p.study.id);
    setImportPreview({ ...r, fileName: file.name });
  };
  const applyImport = async (mode: 'append' | 'replace') => {
    if (!importPreview) return;
    if (mode === 'replace') {
      if (!window.confirm(msg(L, 'حذف كل أنشطة المشروع الحالية واستبدالها؟', 'Supprimer toutes les activités actuelles et les remplacer ?', 'Delete all current activities and replace them?'))) return;
      for (const t of p.tasks) await p.onDeleteTask(t.id);
    }
    await p.onSaveTasks(importPreview.tasks);
    const patch: Partial<ConstructionSettings> = {};
    if (importPreview.resources.length) patch.resources = [...resources, ...importPreview.resources];
    if (!settings.projectStartDate && importPreview.projectStart) patch.projectStartDate = importPreview.projectStart;
    if (Object.keys(patch).length) await saveSettings(patch);
    setImportPreview(null);
  };

  // ---------- reports ----------
  const L_REPORT = {
    title: msg(L, 'تقرير التخطيط', 'Rapport de planning', 'Schedule report'),
    start: msg(L, 'البداية', 'Début', 'Start'),
    finish: msg(L, 'النهاية', 'Fin', 'Finish'),
    duration: msg(L, 'المدة', 'Durée', 'Duration'),
    wd: msg(L, 'يوم عمل', 'j ouvrés', 'work days'),
    statusDate: msg(L, 'تاريخ الحالة', 'Date d’état', 'Status date'),
    gantt: 'Gantt',
    task: msg(L, 'النشاط', 'Activité', 'Activity'),
    float: msg(L, 'الهامش', 'Marge', 'Float'),
    responsible: msg(L, 'المسؤول', 'Responsable', 'Responsible'),
    critical: msg(L, 'المسار الحرج', 'Chemin critique', 'Critical path'),
    driver: msg(L, 'السابق المُحدِّد', 'Prédécesseur pilote', 'Driving predecessor'),
    progress: msg(L, 'التقدم', 'Avancement', 'Progress'),
    planned: msg(L, 'مخطط', 'Prévu', 'Planned'),
    actual: msg(L, 'فعلي', 'Réel', 'Actual'),
    notMeasured: msg(L, 'غير مقاس', 'Non mesuré', 'Not measured'),
    measuredShare: msg(L, 'نسبة المقاس', 'Part mesurée', 'Measured share'),
    basis: msg(L, 'الأساس', 'Base', 'Basis'),
    quantities: msg(L, 'الكميات', 'Quantités', 'Quantities'),
    noStatusDate: msg(L, 'لم يُحدَّد تاريخ الحالة.', 'Aucune date d’état définie.', 'No status date set.'),
    variance: msg(L, 'الانحراف', 'Écarts', 'Variance'),
    projectFinishVariance: msg(L, 'انحراف نهاية المشروع', 'Écart de fin de projet', 'Project finish variance'),
    baseline: msg(L, 'المرجع', 'Référence', 'Baseline'),
    noBaseline: msg(L, 'لا يوجد مرجع.', 'Aucune référence.', 'No baseline.'),
    milestones: msg(L, 'المراحل', 'Jalons', 'Milestones'),
    forecast: msg(L, 'متوقع', 'Prévision', 'Forecast'),
    resources: msg(L, 'حمل الموارد', 'Charge des ressources', 'Resource loading'),
    resource: msg(L, 'المورد', 'Ressource', 'Resource'),
    type: msg(L, 'النوع', 'Type', 'Type'),
    capacity: msg(L, 'السعة/يوم', 'Capacité/j', 'Capacity/day'),
    peak: msg(L, 'الذروة', 'Pic', 'Peak'),
    total: msg(L, 'المجموع', 'Total', 'Total'),
    conflicts: msg(L, 'تعارضات', 'Conflits', 'Conflicts'),
    health: msg(L, 'صحة التخطيط', 'Santé du planning', 'Schedule health'),
    check: msg(L, 'الفحص', 'Contrôle', 'Check'),
    count: msg(L, 'العدد', 'Nombre', 'Count'),
    threshold: msg(L, 'العتبة', 'Seuil', 'Threshold'),
    result: msg(L, 'النتيجة', 'Résultat', 'Result'),
    healthNote: msg(L, 'فحوص حتمية مستوحاة من تقييم DCMA (مجموعة جزئية).', 'Contrôles déterministes inspirés de l’évaluation DCMA (sous-ensemble).', 'Deterministic checks inspired by the DCMA assessment (subset).'),
  };
  const openReport = () => {
    const html = buildScheduleReportHtml({ kinds: [...reportKinds], projectTitle: p.projectTitle, settings: p.officeSettings, tasks: p.tasks, schedule, progress, health, loading, resources, statusDate: settings.statusDate, dir: L === 'ar' ? 'rtl' : 'ltr', lang: L, L: L_REPORT });
    const w = window.open('', '_blank');
    if (!w) return download(html, `${fileBase}_report.html`, 'text/html');
    w.document.open();
    w.document.write(html);
    w.document.close();
  };

  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'schedule', label: msg(L, 'التخطيط', 'Planning', 'Schedule') },
    { id: 'progress', label: msg(L, 'التقدم والانحراف', 'Avancement & écarts', 'Progress & variance') },
    { id: 'resources', label: msg(L, 'الموارد', 'Ressources', 'Resources') },
    { id: 'calendars', label: msg(L, 'التقاويم', 'Calendriers', 'Calendars') },
    { id: 'daily', label: msg(L, 'التقارير اليومية', 'Rapports journaliers', 'Daily reports') },
    { id: 'issues', label: msg(L, 'المشاكل والجودة', 'Problèmes & qualité', 'Issues & quality') },
    { id: 'reports', label: msg(L, 'التقارير', 'Rapports', 'Reports') },
  ];
  const editing = editingId ? p.tasks.find((t) => t.id === editingId) : null;
  const btn = 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40';
  const failedHealth = health.filter((h) => h.status === 'fail').length;

  return (
    <div className="space-y-3" data-testid="construction-view">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1 bg-white p-1.5 rounded-2xl border border-slate-200">
          {tabs.map((t) => (
            <button key={t.id} type="button" data-testid={`ctab-${t.id}`} onClick={() => setTab(t.id)} className={`px-3 py-1.5 rounded-xl text-xs font-bold ${tab === t.id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-slate-100'}`}>
              {t.label}
            </button>
          ))}
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-3 text-xs">
          <label className="flex items-center gap-1">
            {msg(L, 'الانطلاق', 'Démarrage', 'Start')}
            <input type="date" data-testid="construction-start" value={settings.projectStartDate} onChange={(e) => saveSettings({ projectStartDate: e.target.value })} className="px-2 py-1 border border-slate-200 rounded-lg" />
          </label>
          <label className="flex items-center gap-1">
            {msg(L, 'تاريخ الحالة', 'Date d’état', 'Status date')}
            <input type="date" data-testid="construction-status" value={settings.statusDate || ''} onChange={(e) => saveSettings({ statusDate: e.target.value || undefined })} className="px-2 py-1 border border-slate-200 rounded-lg" />
          </label>
          {schedule.ok && schedule.projectFinish && (
            <span className="font-mono text-slate-700" data-testid="project-finish">
              → {schedule.projectFinish} · {schedule.durationDays} {msg(L, 'يوم عمل', 'j', 'wd')}
            </span>
          )}
        </div>
      </div>

      {(schedule.errors.length > 0 || notice) && (
        <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2" data-testid="schedule-errors">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {notice}
          {schedule.errors.map((e, i) => (
            <span key={i}>{ISSUE_TEXT[e.code]?.[L] || e.code}{e.taskIds.length ? `: ${e.taskIds.map((id) => p.tasks.find((t) => t.id === id)?.code || id).join(', ')}` : ''}</span>
          ))}
        </div>
      )}
      {schedule.warnings.length > 0 && (
        <div className="text-[11px] text-amber-800">
          {[...new Set(schedule.warnings.map((w) => w.code))].map((c) => ISSUE_TEXT[c]?.[L] || c).join(' · ')}
        </div>
      )}

      {tab === 'schedule' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" className={btn} data-testid="add-task" onClick={() => addTask('task')}><Plus className="w-3.5 h-3.5" /> {msg(L, 'نشاط', 'Activité', 'Task')}</button>
            <button type="button" className={btn} data-testid="add-milestone" onClick={() => addTask('milestone')}><Diamond className="w-3.5 h-3.5" /> {msg(L, 'مرحلة', 'Jalon', 'Milestone')}</button>
            <button type="button" className={btn} data-testid="add-summary" onClick={() => addTask('summary')}><FolderTree className="w-3.5 h-3.5" /> WBS</button>
            <span className="w-px h-5 bg-slate-200" />
            <button type="button" className={btn} disabled={!selectedId} onClick={indent} data-testid="indent" title={msg(L, 'إزاحة للداخل', 'Abaisser', 'Indent')}><Indent className="w-3.5 h-3.5" /></button>
            <button type="button" className={btn} disabled={!selectedId} onClick={outdent} title={msg(L, 'إزاحة للخارج', 'Hausser', 'Outdent')}><Outdent className="w-3.5 h-3.5" /></button>
            <button type="button" className={btn} disabled={!selectedId} onClick={() => moveRow(-1)}><ArrowUp className="w-3.5 h-3.5" /></button>
            <button type="button" className={btn} disabled={!selectedId} onClick={() => moveRow(1)}><ArrowDown className="w-3.5 h-3.5" /></button>
            <span className="w-px h-5 bg-slate-200" />
            <button type="button" className={btn} disabled={!schedule.ok || !p.tasks.length} onClick={setBaseline} data-testid="set-baseline"><Flag className="w-3.5 h-3.5" /> {msg(L, 'تثبيت المرجع', 'Figer la référence', 'Set baseline')}</button>
            {settings.baselineCapturedAt && <span className="text-[10.5px] text-slate-500">{settings.baselineCapturedAt.slice(0, 10)}</span>}
            <span className="w-px h-5 bg-slate-200" />
            <button type="button" className={btn} onClick={() => setDayWidth((w) => Math.min(40, w + 4))}><ZoomIn className="w-3.5 h-3.5" /></button>
            <button type="button" className={btn} onClick={() => setDayWidth((w) => Math.max(4, w - 4))}><ZoomOut className="w-3.5 h-3.5" /></button>
            <div className="ms-auto flex items-center gap-1.5">
              <label className={`${btn} cursor-pointer`}>
                <Upload className="w-3.5 h-3.5" /> {msg(L, 'استيراد', 'Importer', 'Import')}
                <input type="file" accept=".csv,.xml,.ifc" className="hidden" data-testid="schedule-import" onChange={(e) => { onImportFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              <select className="px-2 py-1.5 rounded-lg text-xs border border-slate-200" value="" disabled={!schedule.ok || !p.tasks.length} onChange={(e) => e.target.value && doExport(e.target.value as 'csv' | 'msp' | 'p6' | 'ifc')} data-testid="schedule-export">
                <option value="">{msg(L, 'تصدير…', 'Exporter…', 'Export…')}</option>
                <option value="csv">CSV</option>
                <option value="msp">MS Project XML</option>
                <option value="p6">Primavera P6 XML</option>
                <option value="ifc">IFC 4.3</option>
              </select>
              <Download className="w-3.5 h-3.5 text-slate-400" />
            </div>
          </div>

          {importPreview && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1" data-testid="import-preview">
              <div className="font-bold">{importPreview.fileName}: {importPreview.tasks.length} {msg(L, 'نشاط', 'activités', 'activities')}{importPreview.resources.length ? ` · ${importPreview.resources.length} ${msg(L, 'مورد', 'ressources', 'resources')}` : ''}</div>
              {importPreview.warnings.slice(0, 8).map((w, i) => <div key={i} className="text-amber-800">• {w}</div>)}
              <div className="flex gap-2 pt-1">
                <button type="button" disabled={!importPreview.tasks.length} onClick={() => applyImport('append')} className="px-3 py-1 rounded-lg bg-blue-600 text-white font-bold disabled:opacity-40" data-testid="import-append">{msg(L, 'إضافة', 'Ajouter', 'Append')}</button>
                <button type="button" disabled={!importPreview.tasks.length} onClick={() => applyImport('replace')} className="px-3 py-1 rounded-lg border border-rose-200 text-rose-700 font-bold disabled:opacity-40">{msg(L, 'استبدال', 'Remplacer', 'Replace')}</button>
                <button type="button" onClick={() => setImportPreview(null)} className="px-3 py-1 rounded-lg border border-slate-200">{msg(L, 'إلغاء', 'Annuler', 'Cancel')}</button>
              </div>
            </div>
          )}

          {!settings.projectStartDate ? (
            <div className="p-8 bg-white rounded-2xl border border-dashed border-slate-300 text-center text-sm text-slate-600">{msg(L, 'حدد تاريخ انطلاق المشروع.', 'Définissez la date de démarrage du projet.', 'Set the project start date.')}</div>
          ) : !p.tasks.length ? (
            <div className="p-8 bg-white rounded-2xl border border-dashed border-slate-300 text-center text-sm text-slate-600">{msg(L, 'أضف مرحلة WBS أو نشاطاً، أو استورد تخطيطاً.', 'Ajoutez une phase WBS ou une activité, ou importez un planning.', 'Add a WBS phase or an activity, or import a schedule.')}</div>
          ) : schedule.ok ? (
            <ScheduleGantt
              tasks={p.tasks}
              schedule={schedule}
              calendarFor={calendarFor}
              statusDate={settings.statusDate}
              selectedId={selectedId}
              collapsed={collapsed}
              dayWidth={dayWidth}
              language={L}
              onSelect={setSelectedId}
              onOpen={setEditingId}
              onToggle={(id) => setCollapsed((c) => { const n = new Set(c); n.has(id) ? n.delete(id) : n.add(id); return n; })}
              onEdit={onGanttEdit}
            />
          ) : null}
          {(selectedId || editing) && !editing && (
            <button type="button" className="text-xs font-semibold text-blue-700" onClick={() => setEditingId(selectedId)}>{msg(L, 'تعديل النشاط المحدد', 'Modifier l’activité sélectionnée', 'Edit selected activity')}</button>
          )}
          {editing && (
            <TaskEditor task={editing} tasks={p.tasks} isSummary={isSummary(editing.id)} calendars={calendars} resources={resources} boqItems={p.boqItems} clients={p.clients} language={L} error={notice} onSave={saveTask} onDelete={deleteTask} onClose={() => setEditingId(null)} />
          )}
        </div>
      )}

      {tab === 'progress' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3" data-testid="construction-progress">
          {!progress ? (
            <p className="text-xs text-slate-500">{msg(L, 'حدد تاريخ الحالة لحساب التقدم والانحراف.', 'Définissez une date d’état pour calculer l’avancement et les écarts.', 'Set a status date to compute progress and variance.')}</p>
          ) : (
            <>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 text-xs">
                {[
                  [msg(L, 'مخطط', 'Prévu', 'Planned'), `${progress.plannedPct.toFixed(1)} %`],
                  [msg(L, 'فعلي', 'Réel', 'Actual'), progress.actualPct === null ? msg(L, 'غير مقاس', 'Non mesuré', 'Not measured') : `${progress.actualPct.toFixed(1)} %`],
                  [msg(L, 'الانحراف', 'Écart', 'Variance'), progress.scheduleVariancePct === null ? '—' : `${progress.scheduleVariancePct > 0 ? '+' : ''}${progress.scheduleVariancePct.toFixed(1)} pt`],
                  [msg(L, 'نهاية المرجع', 'Fin référence', 'Baseline finish'), progress.baselineFinish || '—'],
                  [msg(L, 'النهاية المتوقعة', 'Fin prévue', 'Forecast finish'), `${progress.forecastFinish || '—'}${progress.finishVarianceDays != null ? ` (${progress.finishVarianceDays > 0 ? '+' : ''}${progress.finishVarianceDays} ${msg(L, 'يوم عمل', 'j ouvrés', 'work days')})` : ''}`],
                ].map(([k, v]) => (
                  <div key={k} className="p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                    <div className="text-slate-500">{k}</div>
                    <div className="font-mono font-bold text-sm">{v}</div>
                  </div>
                ))}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px]">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200">
                      <th className="text-start py-1">WBS</th>
                      <th className="text-start">{msg(L, 'النشاط', 'Activité', 'Activity')}</th>
                      <th className="text-end">{msg(L, 'مخطط', 'Prévu', 'Planned')} %</th>
                      <th className="text-end">{msg(L, 'فعلي', 'Réel', 'Actual')} %</th>
                      <th className="text-start ps-2">{msg(L, 'الكميات المصادق عليها', 'Quantités validées', 'Validated quantities')}</th>
                      <th className="text-end">Δ {msg(L, 'بداية', 'début', 'start')}</th>
                      <th className="text-end">Δ {msg(L, 'نهاية', 'fin', 'finish')}</th>
                      <th className="text-end">{msg(L, 'متبقٍ', 'Reste', 'Remaining')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedule.order
                      .map((id) => progress.rows.find((r) => r.taskId === id))
                      .filter((r): r is NonNullable<typeof r> => !!r)
                      .map((r) => {
                        const t = p.tasks.find((x) => x.id === r.taskId)!;
                        const s = schedule.tasks.get(r.taskId)!;
                        return (
                          <tr key={r.taskId} className={`border-b border-slate-50 ${(r.finishVariance || 0) > 0 ? 'bg-rose-50/60' : ''}`}>
                            <td className="py-1 font-mono">{s.wbs}</td>
                            <td>{t.name}</td>
                            <td className="text-end font-mono">{r.plannedPct.toFixed(1)}</td>
                            <td className="text-end font-mono" data-testid={`actual-${t.code}`}>{r.actualPct === null ? '—' : r.actualPct.toFixed(1)}</td>
                            <td className="ps-2 font-mono text-slate-600">{r.measured.map((m) => `${m.executed} / ${m.planned} ${m.unit}`).join(' · ') || (r.basis === 'not_measured' ? msg(L, 'لا توجد قياسات', 'aucune mesure', 'no measurements') : '')}</td>
                            <td className="text-end font-mono">{r.startVariance ?? '—'}</td>
                            <td className="text-end font-mono">{r.finishVariance ?? '—'}</td>
                            <td className="text-end font-mono">{s.remaining ?? '—'}</td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
              <p className="text-[10.5px] text-slate-500">{msg(L, 'التقدم الفعلي = الكميات المنجزة في التقارير اليومية المصادق عليها ÷ كميات BOQ المرتبطة. نشاط جارٍ بلا قياسات يبقى "غير مقاس".', 'Avancement réel = quantités exécutées des rapports journaliers validés ÷ quantités du métré liées. Une activité en cours sans mesure reste « non mesurée ».', 'Actual progress = executed quantities of validated daily reports ÷ linked BOQ quantities. An in-progress activity without measurements stays "not measured".')}</p>
            </>
          )}
        </div>
      )}

      {tab === 'resources' && (
        <ResourcesPanel
          resources={resources}
          loading={loading}
          tasks={p.tasks}
          staff={p.staff}
          equipment={p.equipment}
          language={L}
          onSaveResources={(r) => saveSettings({ resources: r })}
          onLevel={() => levelResources(input, resources)}
          onApplyLevelling={(props) => p.onSaveTasks(props.map((x) => ({ ...p.tasks.find((t) => t.id === x.taskId)!, levelledStart: x.to })))}
          onClearLevelling={() => p.onSaveTasks(p.tasks.filter((t) => t.levelledStart).map((t) => ({ ...t, levelledStart: undefined })))}
        />
      )}

      {tab === 'calendars' && <CalendarsPanel calendars={calendars} defaultCalendarId={settings.defaultCalendarId} language={L} onSave={(cals: WorkCalendar[], def?: string) => saveSettings({ calendars: cals, defaultCalendarId: def })} />}

      {(tab === 'daily' || tab === 'issues') && (
        <SiteRecordsPanel tab={tab} projectId={p.projectId} study={p.study} tasks={p.tasks} reports={p.reports} issues={p.issues} boqItems={p.boqItems} language={L} onSaveReport={p.onSaveReport} onDeleteReport={p.onDeleteReport} onSaveIssue={p.onSaveIssue} onDeleteIssue={p.onDeleteIssue} onSaveBoqItems={p.onSaveBoqItems} />
      )}

      {tab === 'reports' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 text-xs" data-testid="schedule-reports">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['gantt', 'Gantt'],
                  ['critical', L_REPORT.critical],
                  ['progress', L_REPORT.progress],
                  ['variance', L_REPORT.variance],
                  ['milestones', L_REPORT.milestones],
                  ['resources', L_REPORT.resources],
                  ['health', L_REPORT.health],
                ] as Array<[ReportKind, string]>
              ).map(([k, label]) => (
                <label key={k} className="flex items-center gap-1.5">
                  <input type="checkbox" checked={reportKinds.has(k)} onChange={(e) => setReportKinds((s) => { const n = new Set(s); e.target.checked ? n.add(k) : n.delete(k); return n; })} />
                  {label}
                </label>
              ))}
            </div>
            <button type="button" disabled={!schedule.ok || !p.tasks.length || !reportKinds.size} onClick={openReport} data-testid="generate-report" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white font-bold disabled:opacity-40">
              <FileText className="w-4 h-4" /> {msg(L, 'إنشاء التقرير (PDF)', 'Générer le rapport (PDF)', 'Generate report (PDF)')}
            </button>
            <div className="pt-2 border-t border-slate-100">
              <div className="font-bold mb-1">{L_REPORT.health} {failedHealth > 0 && <span className="text-rose-700">({failedHealth})</span>}</div>
              {health.map((h) => (
                <div key={h.id} className="flex justify-between">
                  <span>{h.label[L]}</span>
                  <span className={h.status === 'fail' ? 'text-rose-700 font-bold' : h.status === 'pass' ? 'text-emerald-700' : 'text-slate-400'}>
                    {h.count}/{h.total} · {h.threshold}
                  </span>
                </div>
              ))}
            </div>
          </div>
          <AiAssistPanel
            language={L}
            title={msg(L, 'شرح التخطيط بالذكاء الاصطناعي (قراءة فقط)', 'Explication du planning par l’AI (lecture seule)', 'AI schedule explanation (read-only)')}
            context={{
              project: p.projectTitle,
              statusDate: settings.statusDate,
              projectStart: schedule.projectStart,
              projectFinish: schedule.projectFinish,
              durationWorkDays: schedule.durationDays,
              tasks: schedule.order.map((id) => {
                const t = p.tasks.find((x) => x.id === id)!;
                const s = schedule.tasks.get(id)!;
                return { wbs: s.wbs, name: t.name, summary: s.isSummary, duration: s.duration, start: s.es, finish: s.ef, totalFloat: s.totalFloat, critical: s.critical, baselineFinish: t.baselineFinish, predecessors: taskDependencies(t).map((d) => `${p.tasks.find((x) => x.id === d.predecessorId)?.code}${d.type}${d.lagDays ? d.lagDays : ''}`) };
              }),
              progress: progress && { planned: progress.plannedPct, actual: progress.actualPct, finishVarianceDays: progress.finishVarianceDays },
              resources: loading.map((l) => ({ name: resources.find((r) => r.id === l.resourceId)?.name, peak: l.peak, conflicts: l.conflicts.length })),
              health: health.map((h) => ({ check: h.label.en, count: h.count, status: h.status })),
            }}
          />
        </div>
      )}
    </div>
  );
};
