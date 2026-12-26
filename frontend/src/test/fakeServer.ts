import { vi } from "vitest";

import { api } from "../api/client";
import type { CustomOption, CustomOptionInput } from "../types/custom-option";
import type { DayOptions, DaySlotInput, OptionValues } from "../types/day";
import type { PlanDocument } from "../types/diet-plan";
import type { WeeklySlotInput } from "../types/weekly-plan";
import { parseIsoDate, weekdayIndex } from "../utils/date";
import { axiosFailure, axiosResponse } from "./http";

export type FakeServerOptions = {
  plan: PlanDocument;
  /** What the weekly plan starts with for every weekday, by category. */
  weekly?: Record<string, OptionValues[]>;
  customOptions?: CustomOption[];
  multiSelect?: boolean;
};

/** Answers like the API, and remembers what was saved for each date and weekday. */
export function createFakeServer({
  plan: document,
  weekly = {},
  customOptions = [],
  multiSelect = false,
}: FakeServerOptions) {
  const overrides = new Map<string, OptionValues[]>();
  const weeklySaves = new Map<string, OptionValues[]>();
  let custom = customOptions;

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
          return {
            ...category,
            custom_options: custom.filter(
              (option) => option.meal === meal && option.category === category.category,
            ),
            current: [],
            choices:
              override ??
              weeklySaves.get(`${weekday}|${meal}|${category.category}`) ??
              weekly[category.category] ??
              [],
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
    const [, weekday] = /^\/api\/weekly-plan\/(\d)\/slot$/.exec(url) ?? [];
    if (weekday !== undefined) {
      const slot = body as WeeklySlotInput;
      weeklySaves.set(`${weekday}|${slot.meal}|${slot.category}`, slot.choices);
      return axiosResponse(slot);
    }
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
