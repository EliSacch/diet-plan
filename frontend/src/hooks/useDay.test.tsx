import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AxiosError } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { axiosFailure, axiosResponse } from "../test/http";
import type { Day, DayOptions, DaySlot } from "../types/day";
import {
  dayOptionsQueryOptions,
  dayQueryOptions,
  useDay,
  useDayOptions,
  useSaveDay,
  useSaveDaySlot,
} from "./useDay";

const pasta = {
  meal: "Pranzo",
  category: "Primi",
  name: "Pasta",
  amount: 80,
  unit: "g",
};

const planDay: DayOptions = {
  day: "Giovedì",
  meals: [
    {
      meal: "Pranzo",
      categories: [
        {
          category: "Primi",
          options: [{ name: "Pasta", amount: 80, unit: "g", position: 0 }],
          custom_options: [],
          current: [],
          choices: [],
          overridden: false,
          needs_review: false,
          multi_select: false,
        },
      ],
    },
  ],
};

function renderWithClient<T>(hook: () => T) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const rendered = renderHook(hook, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { client, ...rendered };
}

describe("useDay", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the saved day", async () => {
    const day: Day = { date: "2026-11-19", choices: [pasta] };
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(day));

    const { result } = renderWithClient(() => useDay("2026-11-19"));

    await waitFor(() => expect(result.current.data).toEqual(day));
    expect(get.mock.calls[0]?.[0]).toBe("/api/days/2026-11-19");
  });

  it("keeps request failures", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(422, { code: "VALIDATION_ERROR" }));

    const { result } = renderWithClient(() => useDay("2026-11-19"));

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe("useDayOptions", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns the options for the date", async () => {
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(planDay));

    const { result } = renderWithClient(() => useDayOptions("2026-11-19"));

    await waitFor(() => expect(result.current.data).toEqual(planDay));
    expect(get.mock.calls[0]?.[0]).toBe("/api/days/2026-11-19/options");
  });

  it("does not request the options while disabled", () => {
    const get = vi.spyOn(api, "get");

    const { result } = renderWithClient(() => useDayOptions("2026-11-19", { enabled: false }));

    expect(result.current.fetchStatus).toBe("idle");
    expect(get).not.toHaveBeenCalled();
  });

  it("returns null when there is no active plan or weekday entry", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(404, { code: "NOT_FOUND" }));

    const { result } = renderWithClient(() => useDayOptions("2026-11-19"));

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it.each([
    ["a server error", axiosFailure(500, { code: "INTERNAL_ERROR" })],
    ["a network error", new AxiosError("network")],
    ["a non-axios error", new Error("The request was blocked.")],
  ])("keeps %s", async (_label, error) => {
    vi.spyOn(api, "get").mockRejectedValue(error);

    const { result } = renderWithClient(() => useDayOptions("2026-11-19"));

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe("useSaveDay", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("saves the choices and caches the saved day", async () => {
    const saved: Day = { date: "2026-11-19", choices: [pasta] };
    const put = vi.spyOn(api, "put").mockResolvedValue(axiosResponse(saved));

    const { client, result } = renderWithClient(() => useSaveDay("2026-11-19"));
    await act(() => result.current.mutateAsync([pasta]));

    expect(put).toHaveBeenCalledWith("/api/days/2026-11-19", { choices: [pasta] });
    expect(client.getQueryData(dayQueryOptions("2026-11-19").queryKey)).toEqual(saved);
    expect(client.getQueryData(dayQueryOptions("2026-11-20").queryKey)).toBeUndefined();
  });

  it("marks only that date's options as stale after saving", async () => {
    vi.spyOn(api, "put").mockResolvedValue(
      axiosResponse<Day>({ date: "2026-11-19", choices: [pasta] }),
    );

    const { client, result } = renderWithClient(() => useSaveDay("2026-11-19"));
    client.setQueryData(dayOptionsQueryOptions("2026-11-19").queryKey, planDay);
    client.setQueryData(dayOptionsQueryOptions("2026-11-20").queryKey, planDay);
    await act(() => result.current.mutateAsync([pasta]));

    const state = (date: string) =>
      client.getQueryState(dayOptionsQueryOptions(date).queryKey)?.isInvalidated;
    expect(state("2026-11-19")).toBe(true);
    expect(state("2026-11-20")).toBe(false);
  });

  it("leaves the cached day alone when the save fails", async () => {
    const cached: Day = { date: "2026-11-19", choices: [] };
    vi.spyOn(api, "put").mockRejectedValue(axiosFailure(422, { code: "VALIDATION_ERROR" }));

    const { client, result } = renderWithClient(() => useSaveDay("2026-11-19"));
    client.setQueryData(dayQueryOptions("2026-11-19").queryKey, cached);
    await act(async () => {
      await expect(result.current.mutateAsync([pasta])).rejects.toBeInstanceOf(AxiosError);
    });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(client.getQueryData(dayQueryOptions("2026-11-19").queryKey)).toEqual(cached);
  });
});

describe("useSaveDaySlot", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const slot = { meal: "Pranzo", category: "Primi", choices: [] };

  it("saves one category and refreshes only that date", async () => {
    const put = vi
      .spyOn(api, "put")
      .mockResolvedValue(axiosResponse<DaySlot>({ ...slot, overridden: true }));

    const { client, result } = renderWithClient(() => useSaveDaySlot());
    for (const date of ["2026-11-19", "2026-11-20"]) {
      client.setQueryData(dayOptionsQueryOptions(date).queryKey, planDay);
      client.setQueryData(dayQueryOptions(date).queryKey, { date, choices: [] });
    }
    await act(() => result.current.mutateAsync({ date: "2026-11-19", ...slot }));

    expect(put).toHaveBeenCalledWith("/api/days/2026-11-19/slot", slot);
    const stale = (date: string) => [
      client.getQueryState(dayOptionsQueryOptions(date).queryKey)?.isInvalidated,
      client.getQueryState(dayQueryOptions(date).queryKey)?.isInvalidated,
    ];
    expect(stale("2026-11-19")).toEqual([true, true]);
    expect(stale("2026-11-20")).toEqual([false, false]);
  });

  it("keeps the old data when the save fails", async () => {
    vi.spyOn(api, "put").mockRejectedValue(axiosFailure(422, { code: "VALIDATION_ERROR" }));

    const { client, result } = renderWithClient(() => useSaveDaySlot());
    const { queryKey } = dayOptionsQueryOptions("2026-11-19");
    client.setQueryData(queryKey, planDay);
    await act(async () => {
      await expect(
        result.current.mutateAsync({ date: "2026-11-19", ...slot }),
      ).rejects.toBeInstanceOf(AxiosError);
    });

    expect(client.getQueryData(queryKey)).toEqual(planDay);
    expect(client.getQueryState(queryKey)?.isInvalidated).toBe(false);
  });
});
