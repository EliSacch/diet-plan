import type { ReactNode } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ToastProvider } from "../context/ToastContext";
import { setLocale } from "../i18n";
import { axiosFailure, axiosResponse, deferred } from "../test/http";
import type { CustomOption, CustomOptionInput } from "../types/custom-option";
import type { CustomOptionValues, DayOptions, DaySlotInput, OptionValues } from "../types/day";
import type { PlanDocument } from "../types/diet-plan";
import { parseIsoDate, weekdayIndex } from "../utils/date";
import Home from "./Home";

import { en } from "../i18n/locales/en";

import type { AxiosResponse } from "axios";

const plan: PlanDocument = {
  days: [
    {
      day: "Lunedì",
      meals: [
        {
          meal: "Pranzo",
          categories: [
            {
              category: "Primi",
              options: [
                { name: "Pasta", amount: 80, unit: "g", position: 0 },
                { name: "Riso", amount: 70, unit: "g", position: 1 },
              ],
            },
          ],
        },
      ],
    },
    {
      day: "Martedì",
      meals: [
        {
          meal: "Cena",
          categories: [
            {
              category: "Secondi",
              options: [{ name: "Pesce", amount: 150, unit: "g", position: 0 }],
            },
          ],
        },
      ],
    },
  ],
};

const fullWeekPlan: PlanDocument = {
  days: ["Lunedì", "Martedì", "Mercoledì", "Giovedì", "Venerdì", "Sabato", "Domenica"].map(
    (day) => ({
      day,
      meals: [
        {
          meal: "Pranzo",
          categories: [
            {
              category: "Primi",
              options: [{ name: "Pasta", amount: 80, unit: "g", position: 0 }],
            },
          ],
        },
      ],
    }),
  ),
};

const twoCategoryPlan: PlanDocument = {
  days: [
    {
      day: "Lunedì",
      meals: [
        {
          meal: "Pranzo",
          categories: [
            { category: "Primi", options: [{ name: "Pasta", amount: 80, unit: "g", position: 0 }] },
            {
              category: "Frutta",
              options: [{ name: "Mela", amount: 150, unit: "g", position: 0 }],
            },
          ],
        },
      ],
    },
  ],
};

const pasta: OptionValues = { name: "Pasta", amount: 80, unit: "g" };
const riso: OptionValues = { name: "Riso", amount: 70, unit: "g" };
const pesce: OptionValues = { name: "Pesce", amount: 150, unit: "g" };
const salmone: CustomOptionValues = { id: 7, name: "Salmone", amount: 120, unit: "g" };

type FakeServerOptions = {
  plan?: PlanDocument;
  /** What the weekly plan has for every weekday, by category. */
  weekly?: Record<string, OptionValues[]>;
  customOptions?: CustomOption[];
  multiSelect?: boolean;
};

/** Answers like the API, and remembers what was saved for each date. */
function fakeServer({
  plan: document = plan,
  weekly = {},
  customOptions = [],
  multiSelect = false,
}: FakeServerOptions = {}) {
  const overrides = new Map<string, OptionValues[]>();
  let custom = customOptions;

  function options(date: string): DayOptions | undefined {
    const planDay = document.days[weekdayIndex(parseIsoDate(date)!)];
    if (planDay === undefined) {
      return undefined;
    }
    return {
      day: planDay.day,
      meals: planDay.meals.map(({ meal, categories }) => ({
        meal,
        categories: categories.map((category) => {
          const override = overrides.get(`${date}|${meal}|${category.category}`);
          return {
            ...category,
            custom_options: custom.filter(
              (option) => option.meal === meal && option.category === category.category,
            ),
            current: [],
            choices: override ?? weekly[category.category] ?? [],
            overridden: override !== undefined,
            needs_review: false,
            multi_select: multiSelect,
          };
        }),
      })),
    };
  }

  const get = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/api/diet-plans/active") {
      return axiosResponse(document);
    }
    const [, date = ""] = /^\/api\/days\/([^/]+)\/options$/.exec(url) ?? [];
    const found = options(date);
    if (found === undefined) {
      throw axiosFailure(404, { code: "NOT_FOUND" });
    }
    return axiosResponse(found);
  });
  const put = vi.spyOn(api, "put").mockImplementation(async (url, body) => {
    const [, date] = /^\/api\/days\/([^/]+)\/slot$/.exec(url)!;
    const { meal, category, choices } = body as DaySlotInput;
    const key = `${date}|${meal}|${category}`;
    if (choices === null) {
      overrides.delete(key);
    } else {
      overrides.set(key, choices);
    }
    return axiosResponse({ meal, category, choices: choices ?? [], overridden: choices !== null });
  });
  const post = vi.spyOn(api, "post").mockImplementation(async (_url, body) => {
    const created = { id: custom.length + 1, ...(body as CustomOptionInput) };
    custom = [...custom, created];
    return axiosResponse(created);
  });
  const remove = vi.spyOn(api, "delete").mockImplementation(async (url) => {
    custom = custom.filter((option) => url !== `/api/custom-options/${option.id}`);
    return axiosResponse("");
  });
  return { get, put, post, remove };
}

/** Answers the active plan, and the day's options with `options`. */
function mockOptions(options: () => Promise<AxiosResponse>) {
  return vi
    .spyOn(api, "get")
    .mockImplementation((url) =>
      url === "/api/diet-plans/active" ? Promise.resolve(axiosResponse(plan)) : options(),
    );
}

function CurrentUrl() {
  const location = useLocation();
  return <output data-testid="url">{`${location.pathname}${location.search}`}</output>;
}

function renderHome(path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
  }
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/" element={<Home />} />
      </Routes>
      <CurrentUrl />
      <Link to="/?date=2026-11-16">Previous date link</Link>
    </MemoryRouter>,
    { wrapper: Wrapper },
  );
}

function dayButton(name: string) {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function box(category: string) {
  return screen.findByRole("button", { name: new RegExp(`^${category} `) });
}

async function openPanel(category: string) {
  const opener = await box(category);
  opener.focus();
  fireEvent.click(opener);
  return within(screen.getByRole("dialog", { name: category }));
}

function toastVariant(message: string) {
  return screen.getByText(message).closest("[data-variant]")?.getAttribute("data-variant");
}

function pressedDay() {
  return screen.getByRole("button", { pressed: true }).getAttribute("aria-label");
}

function currentUrl() {
  return screen.getByTestId("url").textContent;
}

describe("Home", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 19, 10, 0));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    setLocale("en");
    vi.restoreAllMocks();
    document.body.style.overflow = "";
  });

  it("shows a loading line while the active plan is loading", () => {
    vi.spyOn(api, "get").mockReturnValue(deferred<AxiosResponse>().promise);

    renderHome();

    expect(screen.getByText("Loading your diet plan…")).toBeTruthy();
  });

  it("shows the upload button when there is no active plan", async () => {
    const get = vi.spyOn(api, "get").mockRejectedValue(axiosFailure(404, { code: "NOT_FOUND" }));

    renderHome();

    expect(await screen.findByLabelText("Upload diet plan")).toBeTruthy();
    expect(screen.getByRole("heading", { name: en.labels.HOME, level: 1 })).toBeTruthy();
    expect(document.title).toBe(`${en.labels.HOME} · Diet Plan`);
    expect(screen.getByText(en.labels.WELCOME_UPLOAD_MEAL_PLAN)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Next day" })).toBeNull();
    expect(get).not.toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/days\//),
      expect.anything(),
    );
  });

  it("shows the catalog message when the active plan request fails", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(500, { code: "INTERNAL_ERROR" }));

    renderHome();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      en.errors.INTERNAL_ERROR,
    );
  });

  it("selects today and shows a box for each category", async () => {
    fakeServer({ plan: fullWeekPlan, weekly: { Primi: [pasta] } });

    renderHome();

    expect((await box("Primi")).textContent).toContain("Pasta 80 g");
    expect(screen.getByRole("heading", { name: en.labels.HOME, level: 1 })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Pranzo" })).toBeTruthy();
    expect(pressedDay()).toBe("Thursday, November 19");
    expect(currentUrl()).toBe("/");
  });

  it("shows several choices in one box, and a dash without choices", async () => {
    fakeServer({ plan: fullWeekPlan, weekly: { Primi: [pasta, riso] } });
    renderHome();
    expect((await box("Primi")).textContent).toContain("Pasta 80 g, Riso 70 g");

    cleanup();
    fakeServer({ plan: fullWeekPlan });
    renderHome();
    expect(await screen.findByRole("button", { name: "Primi Not selected" })).toBeTruthy();
  });

  it("disables unavailable weekdays and falls back to the latest available day", async () => {
    const { get } = fakeServer();

    renderHome();

    expect(await box("Secondi")).toBeTruthy();
    expect(pressedDay()).toBe("Tuesday, November 17");
    expect(dayButton("Monday, November 16").disabled).toBe(false);
    expect(dayButton("Wednesday, November 18").disabled).toBe(true);
    expect(get).toHaveBeenCalledWith("/api/days/2026-11-17/options", expect.anything());
  });

  it("switches days, and clears the date query param when returning to today", async () => {
    fakeServer({ plan: fullWeekPlan });
    renderHome();
    await box("Primi");

    fireEvent.click(dayButton("Next day"));
    expect(currentUrl()).toBe("/?date=2026-11-20");
    expect(pressedDay()).toBe("Friday, November 20");
    expect(await box("Primi")).toBeTruthy();

    fireEvent.click(dayButton("Previous day"));
    expect(currentUrl()).toBe("/");
    expect(pressedDay()).toBe("Thursday, November 19");
  });

  it("changes one category for one date, and still shows it after a reload", async () => {
    const { put } = fakeServer({ weekly: { Primi: [pasta] } });
    renderHome("/?date=2026-11-16");

    const panel = await openPanel("Primi");
    expect(panel.getByText("Pranzo · Only for Monday, November 16")).toBeTruthy();
    fireEvent.click(panel.getByRole("radio", { name: "Riso 70 g" }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));

    expect(await screen.findByText(en.labels.DAY_SAVED)).toBeTruthy();
    expect(put).toHaveBeenCalledExactlyOnceWith("/api/days/2026-11-16/slot", {
      meal: "Pranzo",
      category: "Primi",
      choices: [riso],
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    const changed = screen.getByRole("button", { name: "Primi Riso 70 g Changed for this day" });
    expect(document.activeElement).toBe(changed);

    cleanup();
    renderHome("/?date=2026-11-16");
    expect((await box("Primi")).textContent).toContain("Riso 70 g");

    cleanup();
    renderHome("/?date=2026-11-23");
    expect(await screen.findByRole("button", { name: "Primi Pasta 80 g" })).toBeTruthy();
  });

  it("goes back to the weekly plan", async () => {
    const { put } = fakeServer({ weekly: { Secondi: [pesce] } });
    renderHome();
    const panel = await openPanel("Secondi");
    fireEvent.click(panel.getByRole("radio", { name: en.labels.NOT_SELECTED }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));
    expect(
      await screen.findByRole("button", { name: "Secondi Not selected Changed for this day" }),
    ).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const reopened = await openPanel("Secondi");
    fireEvent.click(reopened.getByRole("button", { name: en.labels.USE_WEEKLY_PLAN }));

    expect(await screen.findByRole("button", { name: "Secondi Pesce 150 g" })).toBeTruthy();
    expect(put).toHaveBeenLastCalledWith("/api/days/2026-11-17/slot", {
      meal: "Cena",
      category: "Secondi",
      choices: null,
    });
  });

  it("keeps the panel and its picks when saving fails", async () => {
    const { put } = fakeServer();
    put.mockRejectedValue(axiosFailure(422, { code: "VALIDATION_ERROR" }));
    renderHome();
    const panel = await openPanel("Secondi");

    fireEvent.click(panel.getByRole("radio", { name: "Pesce 150 g" }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));

    await screen.findByText(en.errors.VALIDATION_ERROR);
    expect(toastVariant(en.errors.VALIDATION_ERROR)).toBe("error");
    expect(panel.getByRole<HTMLInputElement>("radio", { name: "Pesce 150 g" }).checked).toBe(true);
    expect(panel.getByRole<HTMLButtonElement>("button", { name: en.labels.SAVE }).disabled).toBe(
      false,
    );
  });

  it("reports a failed save after moving to another date, and closes the panel", async () => {
    const { put } = fakeServer();
    const request = deferred<AxiosResponse>();
    put.mockReturnValue(request.promise);
    renderHome();
    const panel = await openPanel("Secondi");
    fireEvent.click(panel.getByRole("radio", { name: "Pesce 150 g" }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));

    // The page behind the panel is inert, but the browser's back button still changes the date.
    fireEvent.click(screen.getByText("Previous date link"));
    expect(screen.queryByRole("dialog")).toBeNull();
    request.reject(axiosFailure(500, { code: "INTERNAL_ERROR" }));

    expect(await screen.findByText(en.errors.INTERNAL_ERROR)).toBeTruthy();
  });

  it("leaves another panel open when an earlier save ends", async () => {
    const { put } = fakeServer({ plan: twoCategoryPlan });
    const request = deferred<AxiosResponse>();
    put.mockReturnValue(request.promise);
    renderHome("/?date=2026-11-16");
    const panel = await openPanel("Primi");
    fireEvent.click(panel.getByRole("radio", { name: "Pasta 80 g" }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));
    fireEvent.click(panel.getByRole("button", { name: en.labels.CLOSE }));
    fireEvent.click(screen.getByRole("button", { name: en.labels.DISCARD }));
    await openPanel("Frutta");

    request.resolve(axiosResponse({}));

    expect(await screen.findByText(en.labels.DAY_SAVED)).toBeTruthy();
    expect(screen.getByRole("dialog", { name: "Frutta" })).toBeTruthy();
  });

  it("adds a custom option, selects it, and offers it on another date", async () => {
    const { post, put } = fakeServer();
    renderHome("/?date=2026-11-16");
    const panel = await openPanel("Primi");
    fireEvent.click(panel.getByRole("button", { name: en.labels.ADD_CUSTOM_OPTION }));
    fireEvent.change(panel.getByLabelText(en.labels.NAME), { target: { value: "Farro" } });
    fireEvent.click(panel.getByRole("button", { name: en.labels.ADD }));

    expect(await screen.findByText(en.labels.CUSTOM_OPTION_ADDED)).toBeTruthy();
    const farro = { name: "Farro", amount: null, unit: null };
    expect(post).toHaveBeenCalledWith("/api/custom-options", {
      meal: "Pranzo",
      category: "Primi",
      ...farro,
    });
    expect(await panel.findByRole("button", { name: "Delete Farro" })).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: en.labels.SAVE }));
    expect(await screen.findByText(en.labels.DAY_SAVED)).toBeTruthy();
    expect(put.mock.calls[0]?.[1]).toMatchObject({ choices: [farro] });

    cleanup();
    renderHome("/?date=2026-11-23");
    const other = await openPanel("Primi");
    expect(
      other.getByRole<HTMLInputElement>("radio", { name: "Farro Custom option" }).checked,
    ).toBe(false);
  });

  it("deletes a custom option and stops offering it", async () => {
    const { remove } = fakeServer({
      customOptions: [{ meal: "Cena", category: "Secondi", ...salmone }],
    });
    renderHome();
    const panel = await openPanel("Secondi");

    fireEvent.click(panel.getByRole("button", { name: "Delete Salmone 120 g" }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: en.labels.DELETE_CUSTOM_OPTION_TITLE })).getByRole(
        "button",
        { name: en.labels.DELETE },
      ),
    );

    expect(await screen.findByText(en.labels.CUSTOM_OPTION_DELETED)).toBeTruthy();
    expect(remove).toHaveBeenCalledWith("/api/custom-options/7");
    await waitFor(() => expect(panel.queryByRole("radio", { name: /^Salmone/ })).toBeNull());
  });

  it.each([
    ["adding", "post", axiosFailure(422, { code: "VALIDATION_ERROR" }), en.errors.VALIDATION_ERROR],
    ["deleting", "delete", axiosFailure(404, { code: "NOT_FOUND" }), en.errors.NOT_FOUND],
  ] as const)(
    "shows an error when %s a custom option fails",
    async (_label, method, failure, message) => {
      fakeServer({ customOptions: [{ meal: "Cena", category: "Secondi", ...salmone }] });
      vi.spyOn(api, method).mockRejectedValue(failure);
      renderHome();
      const panel = await openPanel("Secondi");

      if (method === "post") {
        fireEvent.click(panel.getByRole("button", { name: en.labels.ADD_CUSTOM_OPTION }));
        fireEvent.change(panel.getByLabelText(en.labels.NAME), { target: { value: "Tofu" } });
        fireEvent.click(panel.getByRole("button", { name: en.labels.ADD }));
      } else {
        fireEvent.click(panel.getByRole("button", { name: "Delete Salmone 120 g" }));
        fireEvent.click(screen.getByRole("button", { name: en.labels.DELETE }));
      }

      await screen.findByText(message);
      expect(toastVariant(message)).toBe("error");
      expect(panel.getByRole("radio", { name: /^Salmone/ })).toBeTruthy();
    },
  );

  it("shows the date strip and a loading indicator while the day is loading", async () => {
    mockOptions(() => deferred<AxiosResponse>().promise);

    renderHome();

    expect(await screen.findByRole("status", { name: "Loading your day…" })).toBeTruthy();
    expect(pressedDay()).toBe("Tuesday, November 17");
  });

  it("shows the catalog message when the day request fails", async () => {
    mockOptions(() => Promise.reject(axiosFailure(500, { code: "INTERNAL_ERROR" })));

    renderHome();

    expect(await screen.findByRole("alert")).toHaveProperty(
      "textContent",
      en.errors.INTERNAL_ERROR,
    );
    expect(dayButton("Next day")).toBeTruthy();
  });

  it("says so when the plan has no options for the day", async () => {
    mockOptions(() => Promise.reject(axiosFailure(404, { code: "NOT_FOUND" })));

    renderHome();

    expect(await screen.findByText(en.labels.NO_OPTIONS_FOR_DAY)).toBeTruthy();
  });

  it.each([
    ["invalid", "/?date=not-a-date"],
    ["before the limit", "/?date=2026-11-08"],
  ])("opens today when the date query param is %s", async (_label, path) => {
    const { get } = fakeServer({ plan: fullWeekPlan });

    renderHome(path);

    expect(await box("Primi")).toBeTruthy();
    expect(pressedDay()).toBe("Thursday, November 19");
    expect(get.mock.calls.map(([url]) => url)).toEqual([
      "/api/diet-plans/active",
      "/api/days/2026-11-19/options",
    ]);
  });

  it("goes back no further than the Monday of the previous week", async () => {
    fakeServer({ plan: fullWeekPlan });

    renderHome("/?date=2026-11-09");

    expect(await box("Primi")).toBeTruthy();
    expect(pressedDay()).toBe("Monday, November 9");
    expect(dayButton("Previous day").disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Sunday, November 8" })).toBeNull();
  });

  it("disables every date when the active plan has no days", async () => {
    fakeServer({ plan: { days: [] } });

    renderHome();

    expect(await screen.findByText(en.labels.NO_OPTIONS_FOR_DAY)).toBeTruthy();
    expect(dayButton("Thursday, November 19").disabled).toBe(true);
  });
});
