import { queryOptions, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { getDayOptions, saveDaySlot } from "../api/days";
import { planOptionsQueryKey } from "../api/queryKeys";
import type { DaySlotInput } from "../types/day";
import { nullIfNotFound } from "../utils/http";

export function dayOptionsQueryOptions(date: string) {
  return queryOptions({
    queryKey: [...planOptionsQueryKey, "date", date] as const,
    retry: false,
    queryFn: ({ signal }) => nullIfNotFound(getDayOptions(date, signal)),
  });
}

export function useDayOptions(date: string) {
  return useQuery(dayOptionsQueryOptions(date));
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
      queryClient.invalidateQueries({ queryKey: dayOptionsQueryOptions(date).queryKey }),
  });
}
