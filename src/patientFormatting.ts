import { intlLocales, translate, type Language } from "./i18n";

export function formatPatientAge(language: Language, birthDate?: string | null): string {
  if (!birthDate) return "—";
  const [year, month, day] = birthDate.split("-").map(Number);
  const today = new Date();
  const todayUtc = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const birthUtc = Date.UTC(year, month - 1, day);
  if (!Number.isFinite(birthUtc) || birthUtc > todayUtc) return "—";
  const days = Math.floor((todayUtc - birthUtc) / 86_400_000);
  const ageYears = today.getFullYear() - year - (today.getMonth() < month - 1 || (today.getMonth() === month - 1 && today.getDate() < day) ? 1 : 0);
  const unit = (value: number, singular: string, plural: string) => `${value} ${translate(language, value === 1 ? singular : plural)}`;
  if (ageYears >= 1) return unit(ageYears, "an", "ans");
  if (days < 7) return unit(days, "jour", "jours");
  if (days < 30) {
    const weeks = Math.floor(days / 7);
    const remainingDays = days % 7;
    return remainingDays ? `${unit(weeks, "semaine", "semaines")} ${unit(remainingDays, "jour", "jours")}` : unit(weeks, "semaine", "semaines");
  }
  let ageMonths = (today.getFullYear() - year) * 12 + today.getMonth() - (month - 1);
  if (today.getDate() < day) ageMonths -= 1;
  return unit(Math.max(ageMonths, 1), "mois", "mois");
}

export function formatClinicalDate(language: Language, value: string): string {
  return new Intl.DateTimeFormat(intlLocales[language], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}
