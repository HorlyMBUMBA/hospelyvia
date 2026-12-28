export type DateRange = { from: string; to: string };
export type DatePeriod = "all" | "day" | "week" | "month" | "quarter" | "year" | "custom";

export function localDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function periodRange(period: Exclude<DatePeriod, "all" | "custom">, reference = new Date()): DateRange {
  const start = new Date(reference.getFullYear(), reference.getMonth(), reference.getDate());
  const end = new Date(start);
  if (period === "day") {
    // start and end already point to the current local calendar day.
  } else if (period === "week") {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    end.setTime(start.getTime());
    end.setDate(start.getDate() + 6);
  } else if (period === "month") {
    start.setDate(1);
    end.setMonth(start.getMonth() + 1, 0);
  } else if (period === "quarter") {
    const firstMonth = Math.floor(start.getMonth() / 3) * 3;
    start.setMonth(firstMonth, 1);
    end.setMonth(firstMonth + 3, 0);
  } else {
    start.setMonth(0, 1);
    end.setMonth(11, 31);
  }
  return { from: localDateString(start), to: localDateString(end) };
}
