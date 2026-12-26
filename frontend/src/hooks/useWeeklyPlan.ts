import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";

import { inactiveChoicesQueryKey, planOptionsQueryKey } from "../api/queryKeys";
import { getWeeklyPlan, listInactiveChoices, saveWeeklySlot } from "../api/weekly-plan";
import type { WeeklySlotInput } from "../types/weekly-plan";
import { todayIso } from "../utils/date";
import { nullIfNotFound } from "../utils/http";

export function weeklyPlanQueryOptions(weekday: number) {
  return queryOptions({
    queryKey: [...planOptionsQueryKey, "weekday", weekday] as const,
    retry: false,
    queryFn: ({ signal }) => nullIfNotFound(getWeeklyPlan(weekday, signal)),
  });
}

export function inactiveChoicesQueryOptions() {
  return queryOptions({
    queryKey: inactiveChoicesQueryKey,
    retry: false,
    queryFn: ({ signal }) => listInactiveChoices(signal),
  });
}

export function useWeeklyPlan(weekday: number) {
  return useQuery(weeklyPlanQueryOptions(weekday));
}

export function useInactiveChoices() {
  return useQuery(inactiveChoicesQueryOptions());
}

/** For anything that can change many days at once: a weekly choice, or a new diet. */
export function refreshPlanOptions(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({ queryKey: planOptionsQueryKey }),
    queryClient.invalidateQueries({ queryKey: inactiveChoicesQueryKey }),
  ]);
}

/**
 * Saves one category of the weekly plan from today onwards. An empty list clears it, which is
 * also how an inactive choice is removed.
 */
export function useSaveWeeklySlot() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ weekday, ...slot }: Omit<WeeklySlotInput, "valid_from"> & { weekday: number }) =>
      saveWeeklySlot(weekday, { ...slot, valid_from: todayIso() }),
    // Returned, so the save stays pending until the page shows the new choices.
    onSuccess: () => refreshPlanOptions(queryClient),
  });
}
