import { type ComponentProps, useState } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { ToastProvider } from "../context/ToastContext";
import { useCustomOptionActions } from "../hooks/useCustomOptionActions";
import { setLocale } from "../i18n";
import { axiosFailure, deferred } from "../test/http";
import type { CustomOption } from "../types/custom-option";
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
  const onAddCustomOption = vi.fn<DrawerProps["onAddCustomOption"]>();
  const onDeleteCustomOption = vi.fn();
  const onClose = vi.fn();
  let props: DrawerProps = {
    meal: "Pranzo",
    category,
    scope: { date: "2027-01-11" },
    saving: false,
    onSave,
    onUseWeeklyPlan,
    onAddCustomOption,
    onDeleteCustomOption,
    onMultiSelectChange: async () => {},
    onClose,
    ...initial,
  };
  const { rerender, unmount } = render(<CategorySelectDrawer {...props} />);
  const update = (changes: Partial<DrawerProps>) => {
    props = { ...props, ...changes };
    rerender(<CategorySelectDrawer {...props} />);
  };
  if (initial.onMultiSelectChange === undefined) {
    props = {
      ...props,
      onMultiSelectChange: async (enabled) => {
        update({ category: { ...props.category, multi_select: enabled } });
      },
    };
    rerender(<CategorySelectDrawer {...props} />);
  }
  return {
    onSave,
    onUseWeeklyPlan,
    onAddCustomOption,
    onDeleteCustomOption,
    onClose,
    update,
    unmount,
  };
}

const radio = (name: string) => screen.getByRole<HTMLInputElement>("radio", { name });
const checkbox = (name: string) => screen.getByRole<HTMLInputElement>("checkbox", { name });
const multiSwitch = () => screen.getByRole<HTMLInputElement>("switch", { name: `Multiple, Primi` });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const discardPrompt = () => screen.queryByRole("dialog", { name: en.labels.UNSAVED_CHANGES_TITLE });

describe("CategorySelectDrawer", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
        .map((input) => input.closest("label")?.textContent.trim());
      expect(labels).toEqual([
        en.labels.NOT_SELECTED,
        "Pasta 80 g",
        "Riso 70 g",
        "Farro 60 g Custom option",
      ]);
      expect(radio("Riso 70 g").checked).toBe(true);
      expect(button(en.labels.SAVE).disabled).toBe(true);
    });

    it("replaces the choice", () => {
      const { onSave } = renderDrawer(primi({ choices: [riso] }));

      fireEvent.click(radio("Farro 60 g Custom option"));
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

      expect(radio("Pasta 80 g Custom option").checked).toBe(true);
      expect(button("Delete Pasta 80 g")).toBeTruthy();
    });
  });

  describe("with a choice from an older diet", () => {
    const flagged = primi({ choices: [orzo], current: [orzo], needs_review: true });
    const outdatedName = `Orzo ${en.labels.NOT_IN_CURRENT_DIET}`;

    it("marks only that option", () => {
      renderDrawer(flagged);

      expect(radio(outdatedName).checked).toBe(true);
      expect(screen.getAllByText(en.labels.NOT_IN_CURRENT_DIET)).toHaveLength(1);
    });

    it("can be saved as it is, and closed without a warning", () => {
      const { onSave, onClose } = renderDrawer(flagged);

      fireEvent.click(button(en.labels.SAVE));
      expect(onSave).toHaveBeenCalledExactlyOnceWith([orzo]);

      fireEvent.keyDown(screen.getByRole("dialog", { name: "Primi" }), { key: "Escape" });
      expect(discardPrompt()).toBeNull();
      expect(onClose).toHaveBeenCalledOnce();
    });

    it("can be replaced", () => {
      const { onSave } = renderDrawer(flagged);

      fireEvent.click(radio("Pasta 80 g"));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([pasta]);
    });
  });

  describe("with several choices", () => {
    it("saves them in the order they are listed", () => {
      const { onSave } = renderDrawer(primi({ multi_select: true }));

      expect(screen.getByRole("group", { name: "Primi" })).toBeTruthy();
      expect(screen.queryByLabelText(en.labels.NOT_SELECTED)).toBeNull();
      fireEvent.click(checkbox("Farro 60 g Custom option"));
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
      fireEvent.click(checkbox("Farro 60 g Custom option"));
      expect(radio("Farro 60 g Custom option").checked).toBe(true);
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([farro]);
    });
  });

  describe("the Multiple switch", () => {
    it("turns several choices on and off", async () => {
      renderDrawer(primi());

      expect(multiSwitch().checked).toBe(false);
      fireEvent.click(multiSwitch());
      await waitFor(() => expect(multiSwitch().checked).toBe(true));
      expect(screen.getByRole("group", { name: "Primi" })).toBeTruthy();
      expect(screen.queryByLabelText(en.labels.NOT_SELECTED)).toBeNull();

      fireEvent.click(checkbox("Pasta 80 g"));
      fireEvent.click(checkbox("Riso 70 g"));
      fireEvent.click(multiSwitch());
      await waitFor(() => expect(multiSwitch().checked).toBe(false));

      expect(radio("Pasta 80 g").checked).toBe(true);
      expect(radio("Riso 70 g").checked).toBe(false);
    });

    it("keeps leftover saved choices until Multiple is turned off", async () => {
      renderDrawer(primi({ choices: [pasta, riso] }));

      expect(multiSwitch().checked).toBe(false);
      expect(checkbox("Pasta 80 g").checked).toBe(true);
      expect(checkbox("Riso 70 g").checked).toBe(true);

      fireEvent.click(multiSwitch());
      await waitFor(() => expect(multiSwitch().checked).toBe(true));
      fireEvent.click(multiSwitch());
      await waitFor(() => expect(multiSwitch().checked).toBe(false));

      expect(radio("Pasta 80 g").checked).toBe(true);
      expect(screen.queryByRole("checkbox", { name: "Riso 70 g" })).toBeNull();
    });

    it("restores the picks when saving the preference fails", async () => {
      renderDrawer(primi({ multi_select: true, choices: [pasta, riso] }), {
        onMultiSelectChange: vi.fn().mockRejectedValue(new Error("failed")),
      });

      fireEvent.click(multiSwitch());
      await waitFor(() => expect(checkbox("Riso 70 g").checked).toBe(true));

      expect(multiSwitch().checked).toBe(true);
      expect(checkbox("Pasta 80 g").checked).toBe(true);
    });

    it("closes an edit of a pick that Multiple turning off drops", async () => {
      renderDrawer(primi({ multi_select: true, choices: [pasta, riso] }));
      fireEvent.click(button("Edit selection Riso 70 g"));
      expect(screen.getByRole("form", { name: en.labels.EDIT_PICK })).toBeTruthy();

      fireEvent.click(multiSwitch());
      await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect(radio("Pasta 80 g").checked).toBe(true);
    });
  });

  describe("editing a choice", () => {
    function edit(option: string, values: { name?: string; amount?: string }) {
      fireEvent.click(button(`${en.labels.EDIT_PICK} ${option}`));
      const form = screen.getByRole("form", { name: en.labels.EDIT_PICK });
      if (values.name !== undefined) {
        fireEvent.change(within(form).getByLabelText(en.labels.NAME), {
          target: { value: values.name },
        });
      }
      if (values.amount !== undefined) {
        fireEvent.change(within(form).getByLabelText(en.labels.AMOUNT), {
          target: { value: values.amount },
        });
      }
      return form;
    }

    it("is offered only for the selected options", () => {
      renderDrawer(primi({ choices: [riso] }));

      expect(screen.getAllByRole("button", { name: /^Edit selection/ })).toEqual([
        button("Edit selection Riso 70 g"),
      ]);
    });

    it("saves the new amount and leaves the diet's option as it was", () => {
      const { onSave } = renderDrawer(primi({ choices: [riso] }));

      fireEvent.submit(edit("Riso 70 g", { amount: "90" }));
      expect(screen.queryByRole("form")).toBeNull();
      expect(radio("Riso 90 g").checked).toBe(true);
      expect(document.activeElement).toBe(radio("Riso 90 g"));
      expect(radio("Riso 70 g").checked).toBe(false);
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([{ ...riso, amount: 90 }]);
    });

    it("edits one of several choices", () => {
      const { onSave } = renderDrawer(primi({ multi_select: true, choices: [pasta, riso] }));

      fireEvent.submit(edit("Riso 70 g", { amount: "90" }));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([pasta, { ...riso, amount: 90 }]);
    });

    it("keeps one choice when an edit makes two the same", () => {
      const { onSave } = renderDrawer(primi({ multi_select: true, choices: [pasta, riso] }));

      fireEvent.submit(edit("Riso 70 g", { name: "Pasta", amount: "80" }));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([pasta]);
    });

    it("can't be saved until the form is closed", () => {
      renderDrawer(primi({ choices: [riso] }));
      fireEvent.click(radio("Pasta 80 g"));

      const form = edit("Pasta 80 g", { amount: "0" });
      fireEvent.submit(form);
      expect(within(form).getByText(en.labels.AMOUNT_INVALID)).toBeTruthy();
      expect(button(en.labels.SAVE).disabled).toBe(true);

      fireEvent.click(within(form).getByRole("button", { name: en.labels.CANCEL }));
      expect(screen.queryByRole("form")).toBeNull();
      expect(document.activeElement).toBe(radio("Pasta 80 g"));
      expect(button(en.labels.SAVE).disabled).toBe(false);
    });

    it("closes when another option is picked", () => {
      renderDrawer(primi({ choices: [riso] }));
      edit("Riso 70 g", { amount: "90" });

      fireEvent.click(radio("Pasta 80 g"));

      expect(screen.queryByRole("form")).toBeNull();
      expect(radio("Pasta 80 g").checked).toBe(true);
    });
  });

  describe("adding a custom option", () => {
    const created = { id: 8, meal: "Pranzo", category: "Primi", ...orzo };

    function submitOrzo() {
      fireEvent.click(button(en.labels.ADD_CUSTOM_OPTION));
      const form = screen.getByRole("form", { name: en.labels.ADD_CUSTOM_OPTION });
      fireEvent.change(within(form).getByLabelText(en.labels.NAME), { target: { value: "Orzo" } });
      fireEvent.submit(form);
      return form;
    }

    it("adds it to the category and selects it", async () => {
      const onAddCustomOption = vi.fn().mockResolvedValue(created);
      const { onSave } = renderDrawer(primi({ choices: [riso] }), { onAddCustomOption });

      submitOrzo();

      await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect(onAddCustomOption).toHaveBeenCalledExactlyOnceWith({
        meal: "Pranzo",
        category: "Primi",
        ...orzo,
      });
      expect(document.activeElement).toBe(radio("Orzo"));
      fireEvent.click(button(en.labels.SAVE));
      expect(onSave).toHaveBeenCalledExactlyOnceWith([orzo]);
    });

    it("keeps what was picked meanwhile when several are allowed", async () => {
      const request = deferred<CustomOption>();
      const { onSave } = renderDrawer(primi({ multi_select: true, choices: [riso] }), {
        onAddCustomOption: () => request.promise,
      });

      submitOrzo();
      fireEvent.click(checkbox("Pasta 80 g"));
      expect(screen.getByRole("form")).toBeTruthy();
      await act(async () => request.resolve(created));
      fireEvent.click(button(en.labels.SAVE));

      expect(onSave).toHaveBeenCalledExactlyOnceWith([pasta, riso, orzo]);
    });

    it("keeps the choice when it has the same values", async () => {
      renderDrawer(primi({ choices: [orzo], current: [orzo] }), {
        onAddCustomOption: vi.fn().mockResolvedValue(created),
      });

      submitOrzo();

      await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
      expect(radio("Orzo").checked).toBe(true);
      expect(button(en.labels.SAVE).disabled).toBe(true);
    });

    it("shows an error for a duplicate and keeps the form", async () => {
      vi.spyOn(api, "post").mockRejectedValue(axiosFailure(409, { code: "CONFLICT" }));
      function Page() {
        const { addCustomOption, removeCustomOption } = useCustomOptionActions();
        return (
          <CategorySelectDrawer
            meal="Pranzo"
            category={primi()}
            scope={{ weekday: 0 }}
            saving={false}
            onSave={vi.fn()}
            onAddCustomOption={addCustomOption}
            onDeleteCustomOption={removeCustomOption}
            onMultiSelectChange={vi.fn()}
            onClose={vi.fn()}
          />
        );
      }
      render(
        <QueryClientProvider client={new QueryClient()}>
          <ToastProvider>
            <Page />
          </ToastProvider>
        </QueryClientProvider>,
      );

      const form = submitOrzo();

      const message = await screen.findByText(en.labels.CUSTOM_OPTION_EXISTS);
      expect(message.closest("[inert]")).toBeNull();
      expect(within(form).getByLabelText<HTMLInputElement>(en.labels.NAME).value).toBe("Orzo");
      expect(within(form).getByRole<HTMLButtonElement>("button", { name: "Add" }).disabled).toBe(
        false,
      );
    });

    it("ignores an option that arrives after the panel closed", async () => {
      const request = deferred<CustomOption>();
      const { unmount } = renderDrawer(primi(), { onAddCustomOption: () => request.promise });

      submitOrzo();
      unmount();
      await act(async () => request.resolve(created));

      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("returns focus to the button on cancel", () => {
      renderDrawer(primi());
      fireEvent.click(button(en.labels.ADD_CUSTOM_OPTION));

      fireEvent.click(within(screen.getByRole("form")).getByRole("button", { name: "Cancel" }));

      expect(screen.queryByRole("form")).toBeNull();
      expect(document.activeElement).toBe(button(en.labels.ADD_CUSTOM_OPTION));
    });

    it("replaces an open edit", () => {
      renderDrawer(primi({ choices: [riso] }));
      fireEvent.click(button("Edit selection Riso 70 g"));

      fireEvent.click(button(en.labels.ADD_CUSTOM_OPTION));

      expect(screen.getAllByRole("form")).toEqual([
        screen.getByRole("form", { name: en.labels.ADD_CUSTOM_OPTION }),
      ]);
    });
  });

  describe("deleting a custom option", () => {
    const prompt = () =>
      screen.queryByRole("dialog", { name: en.labels.DELETE_CUSTOM_OPTION_TITLE });

    it("asks first, then deletes it and keeps it selected", () => {
      const { onDeleteCustomOption, update } = renderDrawer(primi({ choices: [farro] }));

      fireEvent.click(button("Delete Farro 60 g"));
      expect(within(prompt()!).getByText("Farro 60 g")).toBeTruthy();
      expect(onDeleteCustomOption).not.toHaveBeenCalled();
      fireEvent.click(within(prompt()!).getByRole("button", { name: en.labels.DELETE }));

      expect(onDeleteCustomOption).toHaveBeenCalledExactlyOnceWith(7);
      expect(prompt()).toBeNull();
      expect(document.activeElement).toBe(button(en.labels.ADD_CUSTOM_OPTION));

      update({ category: primi({ custom_options: [], current: [farro], choices: [farro] }) });
      expect(radio("Farro 60 g").checked).toBe(true);
      expect(screen.queryByRole("button", { name: "Delete Farro 60 g" })).toBeNull();
    });

    it("keeps it on cancel", () => {
      const { onDeleteCustomOption } = renderDrawer(primi());

      fireEvent.click(button("Delete Farro 60 g"));
      fireEvent.click(within(prompt()!).getByRole("button", { name: en.labels.CANCEL }));

      expect(prompt()).toBeNull();
      expect(onDeleteCustomOption).not.toHaveBeenCalled();
    });

    it("is offered only for custom options", () => {
      renderDrawer(primi());

      expect(screen.getAllByRole("button", { name: /^Delete/ })).toEqual([
        button("Delete Farro 60 g"),
      ]);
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
    expect(multiSwitch().disabled).toBe(true);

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
            <CategorySelectDrawer
              open={open}
              meal="Pranzo"
              category={primi()}
              scope={{ weekday: 0 }}
              saving={false}
              onSave={vi.fn()}
              onAddCustomOption={vi.fn()}
              onDeleteCustomOption={vi.fn()}
              onMultiSelectChange={vi.fn()}
              onClose={() => setOpen(false)}
            />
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
    expect(screen.getByRole("switch", { name: `${italian.labels.MULTIPLE}, Primi` })).toBeTruthy();
  });
});
