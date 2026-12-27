import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { AxiosError } from "axios";
import { afterEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { axiosFailure, axiosResponse } from "../test/http";
import type { DayOptions, DaySlot } from "../types/day";
import { dayOptionsQueryOptions, useDayOptions, useSaveDaySlot } from "./useDay";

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
    }
    await act(() => result.current.mutateAsync({ date: "2026-11-19", ...slot }));

    expect(put).toHaveBeenCalledWith("/api/days/2026-11-19/slot", slot);
    const stale = (date: string) =>
      client.getQueryState(dayOptionsQueryOptions(date).queryKey)?.isInvalidated;
    expect(stale("2026-11-19")).toBe(true);
    expect(stale("2026-11-20")).toBe(false);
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
