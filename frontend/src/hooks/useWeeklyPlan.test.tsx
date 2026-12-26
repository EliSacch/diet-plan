import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AxiosError } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { axiosFailure, axiosResponse } from "../test/http";
import type { DayOptions } from "../types/day";
import type { InactiveChoices } from "../types/weekly-plan";
import { todayIso } from "../utils/date";
import { dayOptionsQueryOptions } from "./useDay";
import {
  inactiveChoicesQueryOptions,
  useInactiveChoices,
  useSaveWeeklySlot,
  useWeeklyPlan,
  weeklyPlanQueryOptions,
} from "./useWeeklyPlan";

const pasta = { name: "Pasta", amount: 80, unit: "g" };
const monday: DayOptions = { day: "Lunedì", meals: [] };
const inactive: InactiveChoices[] = [
  { weekday: 0, meal: "Pranzo", category: "Primi", choices: [pasta] },
];

function renderWithClient<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  }
  return { client, ...renderHook(hook, { wrapper: Wrapper }) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useWeeklyPlan", () => {
  it("returns the weekday", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(monday));

    const { result } = renderWithClient(() => useWeeklyPlan(0));

    await waitFor(() => expect(result.current.data).toEqual(monday));
    expect(get.mock.calls[0]?.[0]).toBe("/api/weekly-plan/0");
  });

  it("returns null when the diet has no such weekday", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(404, { code: "NOT_FOUND" }));

    const { result } = renderWithClient(() => useWeeklyPlan(6));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it("keeps other failures", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));

    const { result } = renderWithClient(() => useWeeklyPlan(0));

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe("useInactiveChoices", () => {
  it("returns the choices that are not in the diet", async () => {
    vi.spyOn(api, "get").mockResolvedValue(axiosResponse(inactive));

    const { result } = renderWithClient(() => useInactiveChoices());

    await waitFor(() => expect(result.current.data).toEqual(inactive));
  });
});

describe("useSaveWeeklySlot", () => {
  const slot = { meal: "Pranzo", category: "Primi", choices: [pasta] };
  const keys = [
    dayOptionsQueryOptions("2026-11-19").queryKey,
    dayOptionsQueryOptions("2026-11-20").queryKey,
    weeklyPlanQueryOptions(0).queryKey,
    weeklyPlanQueryOptions(3).queryKey,
  ];
  const inactiveKey = inactiveChoicesQueryOptions().queryKey;

  function renderSave() {
    const rendered = renderWithClient(() => useSaveWeeklySlot());
    for (const key of keys) {
      rendered.client.setQueryData<DayOptions | null>(key, monday);
    }
    rendered.client.setQueryData(inactiveKey, inactive);
    const stale = () =>
      [...keys, inactiveKey].map((key) => rendered.client.getQueryState(key)?.isInvalidated);
    return { ...rendered, stale };
  }

  it("saves from today and refreshes every date, weekday and inactive choice", async () => {
    const body = { ...slot, valid_from: todayIso() };
    const put = vi.spyOn(api, "put").mockResolvedValue(axiosResponse(body));

    const { result, stale } = renderSave();
    await act(() => result.current.mutateAsync({ weekday: 3, ...slot }));

    expect(put).toHaveBeenCalledWith("/api/weekly-plan/3/slot", body);
    expect(stale()).toEqual([true, true, true, true, true]);
  });

  it("keeps the old data when the save fails", async () => {
    vi.spyOn(api, "put").mockRejectedValue(axiosFailure(422, { code: "VALIDATION_ERROR" }));

    const { client, result, stale } = renderSave();
    await act(async () => {
      await expect(result.current.mutateAsync({ weekday: 3, ...slot })).rejects.toBeInstanceOf(
        AxiosError,
      );
    });

    expect(stale()).toEqual([false, false, false, false, false]);
    expect(client.getQueryData(keys[0])).toEqual(monday);
    expect(client.getQueryData(inactiveKey)).toEqual(inactive);
  });
});
