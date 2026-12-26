import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getDay, getDayOptions, saveDay, saveDaySlot } from "../api/days";
import { planOptionsQueryKey } from "../api/queryKeys";
import type { DayChoice, DaySlotInput } from "../types/day";
import { nullIfNotFound } from "../utils/http";

export function dayQueryOptions(date: string) {
  return queryOptions({
    queryKey: ["days", date] as const,
    retry: false,
    queryFn: ({ signal }) => getDay(date, signal),
  });
}

export function dayOptionsQueryOptions(date: string) {
  return queryOptions({
    queryKey: [...planOptionsQueryKey, "date", date] as const,
    retry: false,
    queryFn: ({ signal }) => nullIfNotFound(getDayOptions(date, signal)),
  });
}

export function useDay(date: string) {
  return useQuery(dayQueryOptions(date));
}

export function useDayOptions(date: string, { enabled = true }: { enabled?: boolean } = {}) {
  return useQuery({ ...dayOptionsQueryOptions(date), enabled });
}

export function useSaveDay(date: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (choices: DayChoice[]) => saveDay(date, choices),
    onSuccess: (day) => {
      queryClient.setQueryData(dayQueryOptions(date).queryKey, day);
      void queryClient.invalidateQueries({ queryKey: dayOptionsQueryOptions(date).queryKey });
    },
  });
}

/**
 * Saves one category of a date. The date is part of the variables, so a save that ends after
 * the user moved to another day still refreshes its own date.
 */
export function useSaveDaySlot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ date, ...slot }: DaySlotInput & { date: string }) => saveDaySlot(date, slot),
    // Returned, so the save stays pending until the date shows the new choices.
    onSuccess: (_slot, { date }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: dayOptionsQueryOptions(date).queryKey }),
        queryClient.invalidateQueries({ queryKey: dayQueryOptions(date).queryKey }),
      ]),
  });
}
