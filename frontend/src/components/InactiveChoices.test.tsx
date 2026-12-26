import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ToastProvider } from "../context/ToastContext";
import { setLocale } from "../i18n";
import { axiosFailure, axiosResponse, deferred } from "../test/http";
import type { InactiveChoices as InactiveChoice, WeeklySlotInput } from "../types/weekly-plan";
import InactiveChoices from "./InactiveChoices";

import { en } from "../i18n/locales/en";

import type { AxiosResponse } from "axios";

const torta = { name: "Torta", amount: 60, unit: "g" };
const gelato = { name: "Gelato", amount: null, unit: null };

const monday: InactiveChoice = {
  weekday: 0,
  meal: "Pranzo",
  category: "Dolci",
  choices: [torta, gelato],
};
const tuesday: InactiveChoice = { ...monday, weekday: 1, choices: [torta] };
const sunday: InactiveChoice = { ...monday, weekday: 6, meal: "Cena", choices: [gelato] };

/** Lists `initial`, and drops a row when an empty list is saved for it. */
function mockApi(initial: InactiveChoice[]) {
  let items = initial;
  const get = vi.spyOn(api, "get").mockImplementation(async () => axiosResponse(items));
  const put = vi.spyOn(api, "put").mockImplementation(async (url, body) => {
    const { meal, category } = body as WeeklySlotInput;
    items = items.filter(
      (item) =>
        url !== `/api/weekly-plan/${item.weekday}/slot` ||
        item.meal !== meal ||
        item.category !== category,
    );
    return axiosResponse(body);
  });
  return { get, put };
}

function renderList() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ToastProvider>
        <button type="button">Elsewhere</button>
        <InactiveChoices />
      </ToastProvider>
    </QueryClientProvider>,
  );
  return client;
}

const removeButton = (name: string) => screen.findByRole<HTMLButtonElement>("button", { name });

describe("InactiveChoices", () => {
  beforeEach(() => {
    setLocale("en");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 10, 0));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    setLocale("en");
    vi.restoreAllMocks();
  });

  it("lists the choices of every weekday", async () => {
    mockApi([monday, sunday]);
    renderList();

    const section = await screen.findByRole("region", { name: en.labels.NO_LONGER_IN_DIET });
    expect(within(section).getByText(en.labels.NO_LONGER_IN_DIET_HINT)).toBeTruthy();
    const rows = within(section).getAllByRole("listitem");
    expect(within(rows[0]).getByText("Monday · Pranzo · Dolci")).toBeTruthy();
    expect(within(rows[0]).getByText("Torta 60 g, Gelato")).toBeTruthy();
    expect(within(rows[1]).getByText("Sunday · Cena · Dolci")).toBeTruthy();
    expect(within(rows[1]).getByText("Gelato")).toBeTruthy();
  });

  it("shows nothing while loading and when there are none", async () => {
    const { get } = mockApi([]);
    const response = deferred<AxiosResponse>();
    get.mockReturnValueOnce(response.promise);
    const client = renderList();

    expect(screen.queryByRole("heading")).toBeNull();

    await act(async () => response.resolve(axiosResponse([])));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("reports a list that can't be loaded", async () => {
    mockApi([]).get.mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));
    renderList();

    expect((await screen.findByRole("alert")).textContent).toBe(en.errors.INTERNAL_ERROR);
    expect(screen.getByRole("heading", { name: en.labels.NO_LONGER_IN_DIET })).toBeTruthy();
  });

  it("removes a choice from today, and moves the focus to the next one", async () => {
    const { put } = mockApi([monday, tuesday, sunday]);
    renderList();

    const button = await removeButton("Remove Tuesday Pranzo Dolci");
    button.focus();
    fireEvent.click(button);

    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe(
        "Removed from your weekly plan: Tuesday Pranzo Dolci",
      ),
    );
    expect(put).toHaveBeenCalledExactlyOnceWith("/api/weekly-plan/1/slot", {
      meal: "Pranzo",
      category: "Dolci",
      choices: [],
      valid_from: "2026-11-19",
    });
    expect(screen.queryByText("Tuesday · Pranzo · Dolci")).toBeNull();
    expect(screen.getByText("Monday · Pranzo · Dolci")).toBeTruthy();
    const next = await removeButton("Remove Sunday Cena Dolci");
    await waitFor(() => expect(document.activeElement).toBe(next));
  });

  it("keeps the focus in place after the last row, then after the last one left", async () => {
    mockApi([monday, tuesday]);
    renderList();

    fireEvent.click(await removeButton("Remove Tuesday Pranzo Dolci"));
    const left = await removeButton("Remove Monday Pranzo Dolci");
    await waitFor(() => expect(document.activeElement).toBe(left));

    fireEvent.click(left);
    await waitFor(() =>
      expect(screen.queryByRole("region", { name: en.labels.NO_LONGER_IN_DIET })).toBeNull(),
    );
    await waitFor(() => expect(document.activeElement?.className).toBe("inactive-choices"));
  });

  it("blocks other removals meanwhile, and doesn't take the focus back from elsewhere", async () => {
    const { put } = mockApi([monday, tuesday]);
    const response = deferred<AxiosResponse>();
    put.mockReturnValueOnce(response.promise);
    renderList();

    fireEvent.click(await removeButton("Remove Monday Pranzo Dolci"));

    await waitFor(async () =>
      expect((await removeButton("Remove Monday Pranzo Dolci")).getAttribute("aria-busy")).toBe(
        "true",
      ),
    );
    const other = await removeButton("Remove Tuesday Pranzo Dolci");
    expect(other.disabled).toBe(true);
    expect(other.getAttribute("aria-busy")).toBe("false");

    const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
    elsewhere.focus();
    await act(async () => response.resolve(axiosResponse(undefined)));

    await waitFor(() => expect(other.disabled).toBe(false));
    expect(document.activeElement).toBe(elsewhere);
  });

  describe("when a row leaves", () => {
    function mockAnimate() {
      const animation = { onfinish: null as (() => void) | null, cancel: vi.fn() };
      const animate = vi
        .spyOn(Element.prototype, "animate")
        .mockReturnValue(animation as unknown as Animation);
      return { animate, finish: () => act(() => animation.onfinish?.()) };
    }

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("animates it out in its place, out of reach, before dropping it", async () => {
      mockApi([monday, tuesday, sunday]);
      const { animate, finish } = mockAnimate();
      renderList();

      fireEvent.click(await removeButton("Remove Tuesday Pranzo Dolci"));

      const next = await removeButton("Remove Sunday Cena Dolci");
      await waitFor(() => expect(document.activeElement).toBe(next));
      const rows = screen.getAllByRole("listitem");
      expect(rows.map((row) => row.hasAttribute("inert"))).toEqual([false, true, false]);
      expect(animate.mock.contexts).toEqual([rows[1]]);

      finish();
      expect(screen.queryByText("Tuesday · Pranzo · Dolci")).toBeNull();
      expect(screen.getAllByRole("listitem")).toHaveLength(2);
      expect(document.activeElement).toBe(next);
    });

    it("animates the whole section with the last one", async () => {
      mockApi([monday]);
      const { animate, finish } = mockAnimate();
      renderList();

      fireEvent.click(await removeButton("Remove Monday Pranzo Dolci"));

      await waitFor(() => expect(animate).toHaveBeenCalled());
      const section = screen.getByRole("region", { name: en.labels.NO_LONGER_IN_DIET });
      expect(animate.mock.contexts).toEqual([section.parentElement]);

      finish();
      expect(section.isConnected).toBe(false);
    });

    it.each([
      [false, 220],
      [true, 0],
    ])("with reduced motion %s, takes %i ms", async (matches, duration) => {
      vi.stubGlobal("matchMedia", () => ({ matches }));
      mockApi([monday, tuesday]);
      const { animate } = mockAnimate();
      renderList();

      fireEvent.click(await removeButton("Remove Monday Pranzo Dolci"));

      await waitFor(() => expect(animate).toHaveBeenCalled());
      expect(animate.mock.calls[0]?.[1]).toMatchObject({ duration });
    });
  });

  it("keeps the choice and its focus when removing it fails", async () => {
    mockApi([monday, tuesday]).put.mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));
    renderList();

    fireEvent.click(await removeButton("Remove Monday Pranzo Dolci"));

    expect(await screen.findByText(en.errors.INTERNAL_ERROR)).toBeTruthy();
    const button = await removeButton("Remove Monday Pranzo Dolci");
    await waitFor(() => expect(document.activeElement).toBe(button));
    expect(button.disabled).toBe(false);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("uses the current locale", async () => {
    setLocale("it");
    mockApi([monday]);
    renderList();

    expect(await screen.findByRole("region", { name: "Non più nella tua dieta" })).toBeTruthy();
    expect(await removeButton("Rimuovi lunedì Pranzo Dolci")).toBeTruthy();
  });
});
