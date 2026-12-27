import { vi } from "vitest";

import { api } from "../api/client";
import type { CategoryPreference } from "../types/category-preference";
import type { CustomOption, CustomOptionInput } from "../types/custom-option";
import type { DayOptions, DaySlotInput, OptionValues } from "../types/day";
import type { PlanDocument } from "../types/diet-plan";
import type { InactiveChoices, WeeklySlotInput } from "../types/weekly-plan";
import { parseIsoDate, weekdayIndex } from "../utils/date";
import { includesValues } from "../utils/plan";
import { axiosFailure, axiosResponse } from "./http";

export type FakeServerOptions = {
  plan: PlanDocument;
  /** The diet that an upload is read as. */
  nextPlan?: PlanDocument;
  /** What the weekly plan starts with for every weekday, by category. */
  weekly?: Record<string, OptionValues[]>;
  customOptions?: CustomOption[];
  multiSelect?: boolean;
};

type Saved = {
  meal: string;
  category: string;
  choices: OptionValues[];
  /** How many diets had been uploaded, to know a choice from an older one. */
  uploads: number;
};

/**
 * Answers like the API, and remembers what was saved for each date and weekday. Unlike the API,
 * a weekly change or a new diet also applies to past days.
 */
export function createFakeServer({
  plan,
  nextPlan = plan,
  weekly = {},
  customOptions = [],
  multiSelect = false,
}: FakeServerOptions) {
  let document = plan;
  let uploads = 0;
  let custom = customOptions;
  const multiSelectByCategory = new Map<string, boolean>();
  const overrides = new Map<string, Saved>();
  const weeklySaves = new Map<string, Saved & { weekday: number }>();
  for (const [weekday, { meals }] of plan.days.entries()) {
    for (const { meal, categories } of meals) {
      for (const { category } of categories) {
        const choices = weekly[category] ?? [];
        weeklySaves.set(`${weekday}|${meal}|${category}`, {
          weekday,
          meal,
          category,
          choices,
          uploads,
        });
      }
    }
  }

  /** The options of a weekday, with the changes of a date when there is one. */
  function options(weekday: number, date?: string): DayOptions | undefined {
    const planDay = document.days[weekday];
    if (planDay === undefined) {
      return undefined;
    }
    return {
      day: planDay.day,
      meals: planDay.meals.map(({ meal, categories }) => ({
        meal,
        categories: categories.map((category) => {
          const override = overrides.get(`${date}|${meal}|${category.category}`);
          const saved = override ?? weeklySaves.get(`${weekday}|${meal}|${category.category}`);
          const choices = saved?.choices ?? [];
          const custom_options = custom.filter(
            (option) => option.meal === meal && option.category === category.category,
          );
          const offered = [...category.options, ...custom_options];
          const current = choices.filter((choice) => !includesValues(offered, choice));
          return {
            ...category,
            custom_options,
            current,
            choices,
            overridden: override !== undefined,
            needs_review: current.length > 0 && saved?.uploads !== uploads,
            multi_select: multiSelectByCategory.get(category.category) ?? multiSelect,
          };
        }),
      })),
    };
  }

  function inactiveChoices(): InactiveChoices[] {
    return [...weeklySaves.values()]
      .filter(
        ({ weekday, meal, category, choices }) =>
          choices.length > 0 &&
          !document.days[weekday]?.meals.some(
            (entry) =>
              entry.meal === meal && entry.categories.some((item) => item.category === category),
          ),
      )
      .map(({ weekday, meal, category, choices }) => ({ weekday, meal, category, choices }));
  }

  const get = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/api/diet-plans/active") {
      return axiosResponse(document);
    }
    if (url === "/api/weekly-plan/inactive") {
      return axiosResponse(inactiveChoices());
    }
    const [, weekday] = /^\/api\/weekly-plan\/(\d)$/.exec(url) ?? [];
    const [, date = ""] = /^\/api\/days\/([^/]+)\/options$/.exec(url) ?? [];
    const found =
      weekday === undefined
        ? options(weekdayIndex(parseIsoDate(date)!), date)
        : options(Number(weekday));
    if (found === undefined) {
      throw axiosFailure(404, { code: "NOT_FOUND" });
    }
    return axiosResponse(found);
  });
  const put = vi.spyOn(api, "put").mockImplementation(async (url, body) => {
    if (url === "/api/category-preferences") {
      const preference = body as CategoryPreference;
      multiSelectByCategory.set(preference.category, preference.multi_select);
      return axiosResponse(preference);
    }
    const [, weekday] = /^\/api\/weekly-plan\/(\d)\/slot$/.exec(url) ?? [];
    if (weekday !== undefined) {
      const { meal, category, choices } = body as WeeklySlotInput;
      weeklySaves.set(`${weekday}|${meal}|${category}`, {
        weekday: Number(weekday),
        meal,
        category,
        choices,
        uploads,
      });
      return axiosResponse(body);
    }
    const [, date] = /^\/api\/days\/([^/]+)\/slot$/.exec(url)!;
    const { meal, category, choices } = body as DaySlotInput;
    const key = `${date}|${meal}|${category}`;
    if (choices === null) {
      overrides.delete(key);
    } else {
      overrides.set(key, { meal, category, choices, uploads });
    }
    return axiosResponse({ meal, category, choices: choices ?? [], overridden: choices !== null });
  });
  const post = vi.spyOn(api, "post").mockImplementation(async (url, body) => {
    if (url === "/api/diet-plans/upload") {
      document = nextPlan;
      uploads += 1;
      return axiosResponse(document);
    }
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
