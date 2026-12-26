import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { planOptionsQueryKey } from "../api/queryKeys";
import { ToastProvider } from "../context/ToastContext";
import { setLocale } from "../i18n";
import { createFakeServer } from "../test/fakeServer";
import { axiosFailure, deferred } from "../test/http";
import type { PlanDocument } from "../types/diet-plan";
import Home from "./Home";
import WeeklyPlan from "./WeeklyPlan";

import { en } from "../i18n/locales/en";

import type { AxiosResponse } from "axios";

const pasta = { name: "Pasta", amount: 80, unit: "g" };
const riso = { name: "Riso", amount: 70, unit: "g" };

const plan: PlanDocument = {
  days: ["Lunedì", "Martedì", "Mercoledì", "Giovedì"].map((day) => ({
    day,
    meals: [
      {
        meal: "Pranzo",
        categories: [
          {
            category: "Primi",
            options: [
              { ...pasta, position: 0 },
              { ...riso, position: 1 },
            ],
          },
          { category: "Frutta", options: [{ name: "Mela", amount: 150, unit: "g", position: 0 }] },
        ],
      },
    ],
  })),
};

function CurrentUrl() {
  const location = useLocation();
  return <output data-testid="url">{`${location.pathname}${location.search}`}</output>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
  }
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/weekly-plan" element={<WeeklyPlan />} />
      </Routes>
      <CurrentUrl />
    </MemoryRouter>,
    { wrapper: Wrapper },
  );
  return { ...view, client };
}

async function choose(category: string, option: string) {
  fireEvent.click(await screen.findByRole("button", { name: new RegExp(`^${category} `) }));
  const panel = within(screen.getByRole("dialog", { name: category }));
  fireEvent.click(panel.getByRole("radio", { name: option }));
  fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

function dayPicker() {
  return screen.findByLabelText<HTMLSelectElement>(en.labels.DAY);
}

describe("WeeklyPlan", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // A Thursday.
    vi.setSystemTime(new Date(2026, 10, 19, 10, 0));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    setLocale("en");
    vi.restoreAllMocks();
  });

  it("shows a loading line while the active plan is loading", () => {
    vi.spyOn(api, "get").mockReturnValue(deferred<AxiosResponse>().promise);

    renderAt("/weekly-plan");

    expect(screen.getByText(en.labels.LOADING_YOUR_DIET_PLAN)).toBeTruthy();
    expect(screen.getByRole("heading", { name: en.labels.WEEKLY_PLAN, level: 1 })).toBeTruthy();
    expect(document.title).toBe(`${en.labels.WEEKLY_PLAN} · Diet Plan`);
  });

  it("shows the upload button when there is no active plan", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(404, { code: "NOT_FOUND" }));

    renderAt("/weekly-plan");

    expect(await screen.findByLabelText(en.labels.UPLOAD_DIET_PLAN)).toBeTruthy();
    expect(screen.queryByLabelText(en.labels.DAY)).toBeNull();
  });

  it("shows the catalog message when the active plan request fails", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));

    renderAt("/weekly-plan");

    expect((await screen.findByRole("alert")).textContent).toBe(en.errors.INTERNAL_ERROR);
  });

  it("starts from Monday and switches weekdays", async () => {
    const { get } = createFakeServer({ plan });
    renderAt("/weekly-plan");

    expect((await dayPicker()).selectedOptions[0]?.text).toBe("Lunedì");
    expect(await screen.findByRole("button", { name: "Primi Not selected" })).toBeTruthy();
    expect(screen.getByText(en.labels.WEEKLY_PLAN_HINT)).toBeTruthy();

    fireEvent.change(await dayPicker(), { target: { value: "2" } });

    expect(screen.getByTestId("url").textContent).toBe("/weekly-plan?weekday=2");
    expect(await screen.findByRole("button", { name: "Primi Not selected" })).toBeTruthy();
    expect(get).toHaveBeenLastCalledWith("/api/weekly-plan/2", expect.anything());
  });

  it.each([
    ["1", "Martedì"],
    ["6", "Lunedì"],
    ["-1", "Lunedì"],
    ["abc", "Lunedì"],
  ])("opens weekday %s of the URL as %s", async (weekday, day) => {
    createFakeServer({ plan });

    renderAt(`/weekly-plan?weekday=${weekday}`);

    expect((await dayPicker()).selectedOptions[0]?.text).toBe(day);
  });

  it("saves a weekday from today, without offering to go back to the weekly plan", async () => {
    const { put } = createFakeServer({ plan, weekly: { Primi: [pasta] } });
    renderAt("/weekly-plan?weekday=1");

    fireEvent.click(await screen.findByRole("button", { name: "Primi Pasta 80 g" }));
    const panel = within(screen.getByRole("dialog", { name: "Primi" }));
    expect(panel.getByText("Pranzo · Every Tuesday from today")).toBeTruthy();
    expect(panel.queryByRole("button", { name: en.labels.USE_WEEKLY_PLAN })).toBeNull();
    fireEvent.click(panel.getByRole("radio", { name: "Riso 70 g" }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));

    expect(await screen.findByText(en.labels.WEEKLY_PLAN_SAVED)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Primi Riso 70 g" })).toBeTruthy();
    expect(put).toHaveBeenCalledExactlyOnceWith("/api/weekly-plan/1/slot", {
      meal: "Pranzo",
      category: "Primi",
      choices: [riso],
      valid_from: "2026-11-19",
    });
  });

  it("keeps an unsaved choice when a refresh fails", async () => {
    const { get } = createFakeServer({ plan });
    const { client } = renderAt("/weekly-plan");
    fireEvent.click(await screen.findByRole("button", { name: "Primi Not selected" }));
    fireEvent.click(screen.getByRole("radio", { name: "Riso 70 g" }));

    get.mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));
    await act(() => client.refetchQueries({ queryKey: planOptionsQueryKey }));

    expect(await screen.findByText(en.errors.INTERNAL_ERROR)).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("radio", { name: "Riso 70 g" }).checked).toBe(true);
  });

  it("fills in Home on the matching dates, except where a date was changed", async () => {
    createFakeServer({ plan });
    renderAt("/?date=2026-11-26");
    await choose("Primi", "Riso 70 g");

    fireEvent.click(screen.getByRole("button", { name: "Previous day" }));
    fireEvent.click(await screen.findByRole("link", { name: en.labels.WEEKLY_PLAN }));
    fireEvent.change(await dayPicker(), { target: { value: "3" } });
    await choose("Primi", "Pasta 80 g");
    await choose("Frutta", "Mela 150 g");
    fireEvent.click(screen.getByRole("link", { name: en.labels.HOME }));

    // Today is a Thursday, and follows the new weekly plan.
    expect(await screen.findByRole("button", { name: "Primi Pasta 80 g" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Thursday, November 26" }));
    expect(
      await screen.findByRole("button", { name: "Primi Riso 70 g Changed for this day" }),
    ).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Frutta Mela 150 g" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Wednesday, November 25" }));
    expect(await screen.findByRole("button", { name: "Primi Not selected" })).toBeTruthy();
  });

  it("uses the current locale", async () => {
    setLocale("it");
    createFakeServer({ plan });

    renderAt("/weekly-plan");

    expect(screen.getByRole("heading", { name: "Piano settimanale", level: 1 })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Primi Non selezionato" }));
    expect(screen.getByText("Pranzo · Ogni lunedì da oggi")).toBeTruthy();
  });
});
