/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Short / medium / long-term programming table with full traceability
 * (input → standard → formula → result).
 */

import React, { useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type { DemographicScenarioInput, UrbanDiagnosisSummary, UrbanFacilityItem } from '../../types/index.ts';
import type { Language } from '../../i18n/translations.ts';
import { msg } from '../../utils/validation.ts';
import { runMultiHorizonProgramming } from '../../utils/urbanEngine/horizonProgramming.ts';

export const HorizonProgrammingPanel: React.FC<{
  config: DemographicScenarioInput;
  existingDwellings: number;
  facilities: UrbanFacilityItem[];
  diagnosis?: UrbanDiagnosisSummary;
  language: Language;
}> = ({ config, existingDwellings, facilities, diagnosis, language }) => {
  const [showTrace, setShowTrace] = useState(false);
  const result = useMemo(
    () => runMultiHorizonProgramming({ config, existingDwellings, facilities, diagnosis }),
    [config, existingDwellings, facilities, diagnosis]
  );

  if (result.status === 'input_missing' && result.horizons.length === 0) {
    return (
      <div className="p-4 rounded-2xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex items-start gap-2" data-testid="horizon-input-missing">
        <AlertTriangle className="w-4 h-4 shrink-0" />
        <span>
          {msg(
            language,
            'أدخل عدد السكان الحالي وحجم الأسرة لحساب الاحتياجات على المدى القصير والمتوسط والبعيد.',
            'Renseignez la population actuelle et la taille des ménages pour calculer les besoins à court, moyen et long terme.',
            'Enter the current population and household size to compute short, medium and long-term needs.'
          )}
        </span>
      </div>
    );
  }

  const keys = result.horizons[0]?.lines.map((l) => l.key) || [];
  const fmt = (v: number | null, unit: string) =>
    v === null ? msg(language, 'المعيار غير مهيأ', 'Norme non configurée', 'Standard not configured') : `${unit === 'ha' ? v.toFixed(2) : Math.round(v).toLocaleString()} ${unit}`;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3" data-testid="horizon-programming">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-slate-900">
          {msg(language, 'الاحتياجات حسب الآفاق', 'Besoins par horizon', 'Needs by horizon')}
        </h3>
        <button type="button" onClick={() => setShowTrace(!showTrace)} className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
          {showTrace ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {msg(language, 'الصيغ والمعايير', 'Formules & normes', 'Formulas & standards')}
        </button>
      </div>
      {result.missing.includes('growth_rate') || config.tauxAccroissementPct === 0 ? (
        <p className="text-[11px] text-amber-800">
          {msg(language, 'معدل النمو = 0٪: الإسقاط يساوي السكان الحاليين. أدخل معدلاً موثقاً.', 'Taux de croissance = 0 % : la projection égale la population actuelle. Saisissez un taux documenté.', 'Growth rate = 0 %: projection equals current population. Enter a documented rate.')}
        </p>
      ) : null}
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 text-slate-500">
              <th className="py-2 text-start">{msg(language, 'البند', 'Poste', 'Item')}</th>
              {result.horizons.map((h) => (
                <th key={h.years} className="py-2 text-end">
                  +{h.years} {msg(language, 'سنة', 'ans', 'yrs')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {keys.map((k) => {
              const first = result.horizons[0].lines.find((l) => l.key === k)!;
              return (
                <React.Fragment key={k}>
                  <tr className="border-b border-slate-50">
                    <td className="py-2 font-semibold text-slate-800">{first.label[language]}</td>
                    {result.horizons.map((h) => {
                      const line = h.lines.find((l) => l.key === k)!;
                      return (
                        <td key={h.years} className={`py-2 text-end font-mono ${line.value === null ? 'text-amber-700 text-[10.5px]' : 'text-slate-900'}`}>
                          {fmt(line.value, line.unit)}
                        </td>
                      );
                    })}
                  </tr>
                  {showTrace && (
                    <tr className="bg-slate-50/60">
                      <td colSpan={result.horizons.length + 1} className="py-1.5 px-2 text-[10.5px] text-slate-600 font-mono">
                        {result.horizons.map((h) => {
                          const line = h.lines.find((l) => l.key === k)!;
                          return (
                            <div key={h.years}>
                              +{h.years}: {line.formula}
                              {line.standard ? ` · ${line.standard}` : ''}
                            </div>
                          );
                        })}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
