import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { setLocale } from "../i18n";
import type { PlanDocument } from "../types/diet-plan";
import DietPlan from "./DietPlan";

const plan: PlanDocument = {
  days: [
    {
      day: "Lunedì",
      meals: [
        {
          meal: "Colazione",
          categories: [
            {
              category: "Bevande",
              options: [
                {
                  name: "Bevanda a base di avena con calcio e vitamine agg.",
                  amount: 250,
                  unit: "ml",
                  position: 0,
                },
                { name: "Tè", amount: 1, unit: null, position: 1 },
              ],
            },
            {
              category: "Contorni",
              options: [{ name: "Insalata mista", amount: null, unit: null, position: 0 }],
            },
          ],
        },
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

function categoryToggle(name: string) {
  return screen.getByRole<HTMLButtonElement>("button", { name });
}

function visibleOption(label: string) {
  const node = screen.queryByText(label);
  if (node === null || node.closest("[hidden]") !== null) {
    return null;
  }
  return node;
}

function renderPlan(document: PlanDocument = plan) {
  return render(<DietPlan plan={document} />);
}

function pickDay(day: string) {
  fireEvent.click(screen.getByRole("combobox", { name: "Day" }));
  fireEvent.click(screen.getByRole("option", { name: day }));
}

describe("DietPlan", () => {
  afterEach(() => {
    cleanup();
    setLocale("en");
  });

  it("selects the first day and lists all its meals in order", () => {
    renderPlan();

    expect(screen.getByRole("combobox", { name: "Day" }).textContent).toBe("Lunedì");
    fireEvent.click(screen.getByRole("combobox", { name: "Day" }));
    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual([
      "Lunedì",
      "Martedì",
    ]);
    fireEvent.click(screen.getByRole("combobox", { name: "Day" }));

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Colazione", "Pranzo"]);
    expect(screen.queryByRole("button", { name: "Colazione" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pranzo" })).toBeNull();
    expect(screen.getByRole("heading", { level: 3, name: "Bevande" })).toBeTruthy();
    expect(categoryToggle("Bevande").getAttribute("aria-expanded")).toBe("false");
    expect(categoryToggle("Contorni").getAttribute("aria-expanded")).toBe("false");
    expect(categoryToggle("Primi").getAttribute("aria-expanded")).toBe("false");
    expect(visibleOption("Bevanda a base di avena con calcio e vitamine agg. 250 ml")).toBeNull();
    expect(visibleOption("Pasta 80 g")).toBeNull();
    expect(visibleOption("Pesce 150 g")).toBeNull();

    fireEvent.click(categoryToggle("Bevande"));

    expect(categoryToggle("Bevande").getAttribute("aria-expanded")).toBe("true");
    expect(categoryToggle("Contorni").getAttribute("aria-expanded")).toBe("false");
    expect(visibleOption("Bevanda a base di avena con calcio e vitamine agg. 250 ml")).toBeTruthy();
    expect(visibleOption("Tè 1")).toBeTruthy();
    expect(visibleOption("Insalata mista")).toBeNull();

    fireEvent.click(categoryToggle("Contorni"));
    fireEvent.click(categoryToggle("Primi"));

    expect(categoryToggle("Bevande").getAttribute("aria-expanded")).toBe("true");
    expect(visibleOption("Insalata mista")?.textContent).toBe("Insalata mista");
    expect(visibleOption("Pasta 80 g")).toBeTruthy();

    fireEvent.click(categoryToggle("Bevande"));

    expect(categoryToggle("Bevande").getAttribute("aria-expanded")).toBe("false");
    expect(visibleOption("Bevanda a base di avena con calcio e vitamine agg. 250 ml")).toBeNull();
    expect(visibleOption("Pasta 80 g")).toBeTruthy();
  });

  it("shows the meals of the day picked in the select", () => {
    renderPlan();

    fireEvent.click(categoryToggle("Bevande"));
    pickDay("Martedì");

    expect(
      screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent),
    ).toEqual(["Cena"]);
    expect(categoryToggle("Secondi").getAttribute("aria-expanded")).toBe("false");
    expect(visibleOption("Pesce 150 g")).toBeNull();
    expect(visibleOption("Pasta 80 g")).toBeNull();

    fireEvent.click(categoryToggle("Secondi"));

    expect(visibleOption("Pesce 150 g")).toBeTruthy();

    pickDay("Lunedì");

    expect(categoryToggle("Bevande").getAttribute("aria-expanded")).toBe("false");
    expect(visibleOption("Tè 1")).toBeNull();
  });

  it("falls back to the first day when the selected day is no longer in the plan", () => {
    const { rerender } = renderPlan();
    pickDay("Martedì");

    rerender(<DietPlan plan={{ days: [plan.days[0]] }} />);

    expect(screen.getByRole("combobox", { name: "Day" }).textContent).toBe("Lunedì");
    fireEvent.click(categoryToggle("Primi"));
    expect(visibleOption("Pasta 80 g")).toBeTruthy();
  });

  it("renders nothing for a plan without days", () => {
    const { container } = renderPlan({ days: [] });

    expect(container.firstChild).toBeNull();
  });

  it("uses the current locale for the day label", () => {
    setLocale("it");

    renderPlan();

    expect(screen.getByRole("combobox", { name: "Giorno" })).toBeTruthy();
  });
});
