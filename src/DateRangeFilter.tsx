import { useEffect, useState } from "react";
import { translate, type Language } from "./i18n";
import { periodRange, type DatePeriod, type DateRange } from "./dateRange";

export function DateRangeFilter({ language, value, onChange, allowAll = true, initialPeriod }: {
  language: Language;
  value: DateRange | null;
  onChange: (value: DateRange | null) => void;
  allowAll?: boolean;
  initialPeriod?: Exclude<DatePeriod, "all" | "custom">;
}) {
  const tr = (text: string) => translate(language, text);
  const matchedPreset = value ? (["day", "week", "month", "quarter", "year"] as const).find((preset) => {
    const range = periodRange(preset);
    return range.from === value.from && range.to === value.to;
  }) : undefined;
  const derivedPeriod: DatePeriod = matchedPreset ?? (value ? "custom" : allowAll ? "all" : initialPeriod ?? "week");
  const [period, setPeriod] = useState<DatePeriod>(derivedPeriod);
  useEffect(() => {
    if (!value) setPeriod(allowAll ? "all" : initialPeriod ?? "week");
    else if (period === "all") setPeriod(matchedPreset ?? "custom");
  }, [value?.from, value?.to, allowAll, initialPeriod, period, matchedPreset]);
  function choosePeriod(next: DatePeriod) {
    setPeriod(next);
    if (next === "all") { onChange(null); return; }
    if (next !== "custom") onChange(periodRange(next));
    else if (!value) onChange(periodRange("week"));
  }
  return <div className="date-range-filter">
    <label>{tr("Période")}<select value={period} onChange={(event) => choosePeriod(event.target.value as DatePeriod)}>
      {allowAll && <option value="all">{tr("Toutes les dates")}</option>}
      <option value="day">{tr("Aujourd’hui")}</option>
      <option value="week">{tr("Semaine en cours")}</option><option value="month">{tr("Mois en cours")}</option><option value="quarter">{tr("Trimestre en cours")}</option><option value="year">{tr("Année en cours")}</option><option value="custom">{tr("Personnalisée")}</option>
    </select></label>
    <label>{tr("Du")}<input type="date" value={value?.from ?? ""} max={value?.to} onChange={(event) => { setPeriod("custom"); onChange({ from: event.target.value, to: value?.to || event.target.value }); }} /></label>
    <label>{tr("Au")}<input type="date" value={value?.to ?? ""} min={value?.from} onChange={(event) => { setPeriod("custom"); onChange({ from: value?.from || event.target.value, to: event.target.value }); }} /></label>
  </div>;
}
