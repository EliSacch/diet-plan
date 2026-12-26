import { type ComponentProps, useState } from "react";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import type { DayOptionsCategory } from "../types/day";
import CategorySelectDrawer from "./CategorySelectDrawer";
import PlanSlots from "./PlanSlots";

import { en } from "../i18n/locales/en";
import { it as italian } from "../i18n/locales/it";

const pasta = { name: "Pasta", amount: 80, unit: "g" };
const riso = { name: "Riso", amount: 70, unit: "g" };
const farro = { name: "Farro", amount: 60, unit: "g" };
const orzo = { name: "Orzo", amount: null, unit: null };

function primi(values: Partial<DayOptionsCategory> = {}): DayOptionsCategory {
  return {
    category: "Primi",
    options: [
      { ...pasta, position: 0 },
      { ...riso, position: 1 },
    ],
    custom_options: [{ ...farro, id: 7 }],
    current: [],
    choices: [],
    overridden: false,
    needs_review: false,
    multi_select: false,
    ...values,
  };
}

type DrawerProps = ComponentProps<typeof CategorySelectDrawer>;

function renderDrawer(category: DayOptionsCategory, initial: Partial<DrawerProps> = {}) {
  const onSave = vi.fn();
  const onUseWeeklyPlan = vi.fn();
  const onClose = vi.fn();
  let props: DrawerProps = {
    meal: "Pranzo",
    category,
    scope: { date: "2027-01-11" },
    saving: false,
    onSave,
    onUseWeeklyPlan,
    onClose,
    ...initial,
  };
  const { rerender } = render(<CategorySelectDrawer {...props} />);
  const update = (changes: Partial<DrawerProps>) => {
    props = { ...props, ...changes };
    rerender(<CategorySelectDrawer {...props} />);
  };
  return { onSave, onUseWeeklyPlan, onClose, update };
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
const checkbox = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const discardPrompt = () => screen.queryByRole("dialog", { name: en.labels.UNSAVED_CHANGES_TITLE });

describe("CategorySelectDrawer", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    cleanup();
  });

  it.each([
    ["en", { date: "2027-01-11" }, "Pranzo · Only for Monday, January 11"],
    ["en", { weekday: 0 }, "Pranzo · Every Monday from today"],
    ["en", { weekday: 6 }, "Pranzo · Every Sunday from today"],
    ["it", { date: "2027-01-11" }, "Pranzo · Solo per lunedì 11 gennaio"],
    ["it", { weekday: 6 }, "Pranzo · Ogni domenica da oggi"],
  ])("says what a save affects in %s for %o", (locale, scope, text) => {
    setLocale(locale);
    renderDrawer(primi(), { scope });

    const dialog = screen.getByRole("dialog", { name: "Primi" });
    const description = document.getElementById(dialog.getAttribute("aria-describedby")!);
    expect(description?.textContent).toBe(text);
  });

  describe("with one choice", () => {
    it("lists the diet and custom options with the saved one selected", () => {
      renderDrawer(primi({ choices: [riso] }));

      const group = screen.getByRole("radiogroup", { name: "Primi" });
      const labels = within(group)
        .getAllByRole("radio")
        .map((input) => input.closest("label")?.textContent);
      expect(labels).toEqual([en.labels.NOT_SELECTED, "Pasta 80 g", "Riso 70 g", "Farro 60 g"]);
      expect(radio("Riso 70 g").checked).toBe(true);
      expect(button(en.labels.SAVE).disabled).toBe(true);
    });

    it("replaces the choice", () => {
      const { onSave } = renderDrawer(primi({ choices: [riso] }));

      fireEvent.click(radio("Farro 60 g"));
      expect(radio("Riso 70 g").checked).toBe(false);
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([farro]);
    });

    it("clears the choice", () => {
      const { onSave } = renderDrawer(primi({ choices: [riso] }));

      fireEvent.click(radio(en.labels.NOT_SELECTED));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([]);
    });

    it("has nothing to save after going back to the saved choice", () => {
      renderDrawer(primi({ choices: [riso] }));

      fireEvent.click(radio("Pasta 80 g"));
      expect(button(en.labels.SAVE).disabled).toBe(false);
      fireEvent.click(radio("Riso 70 g"));

      expect(button(en.labels.SAVE).disabled).toBe(true);
    });

    it("keeps a choice that is not offered any more selectable", () => {
      renderDrawer(primi({ choices: [orzo], current: [orzo] }));

      fireEvent.click(radio("Pasta 80 g"));
      fireEvent.click(radio("Orzo"));

      expect(radio("Orzo").checked).toBe(true);
    });

    it("lists a custom option that the diet also has only once", () => {
      renderDrawer(primi({ custom_options: [{ ...pasta, id: 7 }], choices: [pasta] }));

      expect(radio("Pasta 80 g").checked).toBe(true);
    });
  });

  describe("with several choices", () => {
    it("saves them in the order they are listed", () => {
      const { onSave } = renderDrawer(primi({ multi_select: true }));

      expect(screen.getByRole("group", { name: "Primi" })).toBeTruthy();
      expect(screen.queryByLabelText(en.labels.NOT_SELECTED)).toBeNull();
      fireEvent.click(checkbox("Farro 60 g"));
      fireEvent.click(checkbox("Pasta 80 g"));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([pasta, farro]);
    });

    it("clears them one by one", () => {
      const { onSave } = renderDrawer(primi({ multi_select: true, choices: [pasta, riso] }));

      fireEvent.click(checkbox("Pasta 80 g"));
      expect(checkbox("Riso 70 g").checked).toBe(true);
      fireEvent.click(checkbox("Riso 70 g"));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([]);
    });

    it("shows several saved choices of a category that now allows one", () => {
      const { onSave } = renderDrawer(primi({ choices: [pasta, riso] }));

      expect(checkbox("Pasta 80 g").checked).toBe(true);
      expect(checkbox("Riso 70 g").checked).toBe(true);
      fireEvent.click(checkbox("Farro 60 g"));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([farro]);
    });
  });

  it("goes back to the weekly plan when the date has a change", () => {
    const { onSave, onUseWeeklyPlan } = renderDrawer(primi({ choices: [riso], overridden: true }));

    fireEvent.click(button(en.labels.USE_WEEKLY_PLAN));

    expect(onUseWeeklyPlan).toHaveBeenCalledOnce();
    expect(onSave).not.toHaveBeenCalled();
  });

  it("does not offer the weekly plan when the date already follows it", () => {
    renderDrawer(primi({ choices: [riso] }));

    expect(screen.queryByRole("button", { name: en.labels.USE_WEEKLY_PLAN })).toBeNull();
  });

  it("blocks changes while saving and keeps the picks if the save fails", () => {
    const { update } = renderDrawer(primi({ choices: [riso], overridden: true }));
    fireEvent.click(radio("Pasta 80 g"));

    update({ saving: true });
    expect(button(en.labels.SAVING).disabled).toBe(true);
    expect(button(en.labels.USE_WEEKLY_PLAN).disabled).toBe(true);
    expect(screen.getAllByRole<HTMLInputElement>("radio").every((input) => input.disabled)).toBe(
      true,
    );

    update({ saving: false });
    expect(radio("Pasta 80 g").checked).toBe(true);
    expect(button(en.labels.SAVE).disabled).toBe(false);
  });

  describe("closing", () => {
    it("closes right away without changes", () => {
      const { onClose } = renderDrawer(primi({ choices: [riso] }));

      fireEvent.keyDown(window, { key: "Escape" });

      expect(onClose).toHaveBeenCalledOnce();
      expect(discardPrompt()).toBeNull();
    });

    it("asks before discarding changes", () => {
      const { onClose } = renderDrawer(primi({ choices: [riso] }));
      fireEvent.click(radio("Pasta 80 g"));

      fireEvent.click(button(en.labels.CLOSE));
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.click(within(discardPrompt()!).getByRole("button", { name: en.labels.CANCEL }));
      expect(discardPrompt()).toBeNull();
      expect(radio("Pasta 80 g").checked).toBe(true);

      fireEvent.click(button(en.labels.CLOSE));
      fireEvent.click(within(discardPrompt()!).getByRole("button", { name: en.labels.DISCARD }));
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("returns focus to the box that opened it", () => {
      function Page() {
        const [open, setOpen] = useState(false);
        return (
          <>
            <PlanSlots
              meals={[{ meal: "Pranzo", categories: [primi()] }]}
              onSelect={() => setOpen(true)}
            />
            {open ? (
              <CategorySelectDrawer
                meal="Pranzo"
                category={primi()}
                scope={{ weekday: 0 }}
                saving={false}
                onSave={vi.fn()}
                onClose={() => setOpen(false)}
              />
            ) : null}
          </>
        );
      }
      render(<Page />);
      const box = screen.getByRole("button", { name: /^Primi/ });
      box.focus();
      fireEvent.click(box);
      expect(document.activeElement).toBe(button(en.labels.CLOSE));

      fireEvent.click(button(en.labels.CLOSE));

      expect(screen.queryByRole("dialog")).toBeNull();
      expect(document.activeElement).toBe(box);
    });
  });

  it("uses the current locale", () => {
    setLocale("it");
    renderDrawer(primi({ overridden: true }));

    expect(radio(italian.labels.NOT_SELECTED).checked).toBe(true);
    expect(button(italian.labels.USE_WEEKLY_PLAN)).toBeTruthy();
  });
});
