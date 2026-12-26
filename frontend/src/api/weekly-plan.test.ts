import { describe, expect, it, vi } from "vitest";

import { axiosResponse } from "../test/http";
import type { DayOptions } from "../types/day";
import type { InactiveChoices, WeeklySlotInput } from "../types/weekly-plan";
import { api } from "./client";
import { getWeeklyPlan, listInactiveChoices, saveWeeklySlot } from "./weekly-plan";

const pasta = { name: "Pasta", amount: 80, unit: "g" };

describe("getWeeklyPlan", () => {
  it("requests the weekday with the abort signal", async () => {
    const monday: DayOptions = { day: "Lunedì", meals: [] };
    const signal = new AbortController().signal;
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(monday));

    await expect(getWeeklyPlan(0, signal)).resolves.toEqual(monday);
    expect(get).toHaveBeenCalledWith("/api/weekly-plan/0", { signal });
  });
});

describe("listInactiveChoices", () => {
  it("requests the choices of every weekday with the abort signal", async () => {
    const inactive: InactiveChoices[] = [
      { weekday: 1, meal: "Pranzo", category: "Primi", choices: [pasta] },
    ];
    const signal = new AbortController().signal;
    const get = vi.spyOn(api, "get").mockResolvedValue(axiosResponse(inactive));

    await expect(listInactiveChoices(signal)).resolves.toEqual(inactive);
    expect(get).toHaveBeenCalledWith("/api/weekly-plan/inactive", { signal });
  });
});

describe("saveWeeklySlot", () => {
  it("puts one category with its start date and returns it", async () => {
    const slot: WeeklySlotInput = {
      meal: "Pranzo",
      category: "Primi",
      choices: [pasta],
      valid_from: "2027-01-04",
    };
    const put = vi.spyOn(api, "put").mockResolvedValue(axiosResponse(slot));

    await expect(saveWeeklySlot(6, slot)).resolves.toEqual(slot);
    expect(put).toHaveBeenCalledWith("/api/weekly-plan/6/slot", slot);
  });
});
