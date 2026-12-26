import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import type { DayOptionsCategory, DayOptionsMeal } from "../types/day";
import PlanSlots from "./PlanSlots";

import { en } from "../i18n/locales/en";
import { it as italian } from "../i18n/locales/it";

const pasta = { name: "Pasta", amount: 80, unit: "g" };
const insalata = { name: "Insalata mista", amount: null, unit: null };
const carote = { name: "Carote", amount: 200, unit: "g" };

function slot(category: string, values: Partial<DayOptionsCategory> = {}): DayOptionsCategory {
  return {
    category,
    options: [],
    custom_options: [],
    current: [],
    choices: [],
    overridden: false,
    needs_review: false,
    multi_select: false,
    ...values,
  };
}

function renderSlots(meals: DayOptionsMeal[]) {
  const onSelect = vi.fn();
  render(<PlanSlots meals={meals} onSelect={onSelect} />);
  return { onSelect };
}

describe("PlanSlots", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    cleanup();
  });

  it("groups the categories by meal, in the order of the diet", () => {
    renderSlots([
      { meal: "Pranzo", categories: [slot("Primi"), slot("Contorni")] },
      { meal: "Cena", categories: [slot("Secondi")] },
    ]);

    const headings = screen.getAllByRole("heading", { level: 2 });
    expect(headings.map((heading) => heading.textContent)).toEqual(["Pranzo", "Cena"]);
    const lists = screen.getAllByRole("list");
    expect(lists.map((list) => within(list).getAllByRole("button").length)).toEqual([2, 1]);
  });

  it.each([
    ["one choice", slot("Primi", { choices: [pasta] }), "Primi Pasta 80 g"],
    [
      "several choices",
      slot("Contorni", { choices: [insalata, carote], multi_select: true }),
      "Contorni Insalata mista, Carote 200 g",
    ],
    ["no choices", slot("Frutta"), "Frutta Not selected"],
    [
      "a change for the day",
      slot("Primi", { choices: [pasta], overridden: true }),
      "Primi Pasta 80 g Changed for this day",
    ],
    [
      "a category cleared for the day",
      slot("Primi", { overridden: true }),
      "Primi Not selected Changed for this day",
    ],
    [
      "a choice from an older diet",
      slot("Primi", { choices: [pasta], needs_review: true }),
      "Primi Pasta 80 g Not in your current diet",
    ],
    [
      "a change for the day from an older diet",
      slot("Primi", { choices: [pasta], overridden: true, needs_review: true }),
      "Primi Pasta 80 g Changed for this day Not in your current diet",
    ],
  ])("names the box with its category and %s", (_label, category, name) => {
    renderSlots([{ meal: "Pranzo", categories: [category] }]);

    const button = screen.getByRole("button", { name });
    expect(button.getAttribute("aria-haspopup")).toBe("dialog");
  });

  it("shows a dash that screen readers skip when nothing is chosen", () => {
    renderSlots([{ meal: "Pranzo", categories: [slot("Primi")] }]);

    expect(screen.getByText("–").getAttribute("aria-hidden")).toBe("true");
  });

  it("reports the meal and category of the selected box", () => {
    const { onSelect } = renderSlots([
      { meal: "Pranzo", categories: [slot("Primi"), slot("Contorni")] },
      { meal: "Cena", categories: [slot("Contorni")] },
    ]);

    fireEvent.click(screen.getAllByRole("button", { name: /^Contorni/ })[1]);

    expect(onSelect).toHaveBeenCalledExactlyOnceWith("Cena", "Contorni");
  });

  it("uses the current locale", () => {
    setLocale("it");
    renderSlots([{ meal: "Pranzo", categories: [slot("Primi", { overridden: true })] }]);

    expect(
      screen.getByRole("button", {
        name: `Primi ${italian.labels.NOT_SELECTED} ${italian.labels.CHANGED_FOR_THIS_DAY}`,
      }),
    ).toBeTruthy();
    expect(screen.queryByText(en.labels.NOT_SELECTED)).toBeNull();
  });
});
