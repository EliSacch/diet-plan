import { describe, expect, it, vi } from "vitest";

import { axiosResponse } from "../test/http";
import type { DayOptions, DaySlot } from "../types/day";
import { api } from "./client";
import { getDayOptions, saveDaySlot } from "./days";

const planDay: DayOptions = {
  day: "Giovedì",
  meals: [
    {
      meal: "Pranzo",
      categories: [
        {
          category: "Primi",
          options: [{ name: "Pasta", amount: 80, unit: "g", position: 0 }],
          custom_options: [{ id: 7, name: "Pasta di farro", amount: 70, unit: "g" }],
          current: [{ name: "Pasta", amount: 100, unit: "g" }],
          choices: [{ name: "Pasta", amount: 100, unit: "g" }],
          overridden: true,
          needs_review: false,
          multi_select: false,
        },
      ],
    },
  ],
};

describe("getDayOptions", () => {
  it("requests the day's options with the abort signal", async () => {
    const signal = new AbortController().signal;
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(planDay));

    await expect(getDayOptions("2026-11-19", signal)).resolves.toEqual(planDay);
    expect(get).toHaveBeenCalledWith("/api/days/2026-11-19/options", { signal });
  });
});

describe("saveDaySlot", () => {
  it.each([
    ["choices", [{ name: "Riso", amount: 70, unit: "g" }]],
    ["an empty list", []],
    ["null", null],
  ])("puts %s for one category and returns it", async (_label, choices) => {
    const saved: DaySlot = {
      meal: "Pranzo",
      category: "Primi",
      choices: choices ?? [],
      overridden: choices !== null,
    };
    const put = vi.spyOn(api, "put").mockResolvedValue(axiosResponse(saved));
    const slot = { meal: "Pranzo", category: "Primi", choices };

    await expect(saveDaySlot("2026-11-19", slot)).resolves.toEqual(saved);
    expect(put).toHaveBeenCalledWith("/api/days/2026-11-19/slot", slot);
  });
});
