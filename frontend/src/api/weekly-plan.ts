import type { DayOptions } from "../types/day";
import type { InactiveChoices, WeeklySlot, WeeklySlotInput } from "../types/weekly-plan";
import { api } from "./client";

/** `weekday` is 0 for Monday, as in `weekdayIndex`. */
export async function getWeeklyPlan(weekday: number, signal: AbortSignal) {
  const { data } = await api.get<DayOptions>(`/api/weekly-plan/${weekday}`, { signal });
  return data;
}

export async function listInactiveChoices(signal: AbortSignal) {
  const { data } = await api.get<InactiveChoices[]>("/api/weekly-plan/inactive", { signal });
  return data;
}

export async function saveWeeklySlot(weekday: number, slot: WeeklySlotInput) {
  const { data } = await api.put<WeeklySlot>(`/api/weekly-plan/${weekday}/slot`, slot);
  return data;
}
