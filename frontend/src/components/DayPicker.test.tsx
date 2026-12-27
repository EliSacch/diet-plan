import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import DayPicker from "./DayPicker";

const days = ["Lunedì", "Martedì", "Mercoledì"];

function dayPicker() {
  return screen.getByRole("combobox", { name: "Day" });
}

function openPicker() {
  fireEvent.click(dayPicker());
}

describe("DayPicker", () => {
  afterEach(() => {
    cleanup();
    setLocale("en");
  });

  it("lists the days in order and shows the selected one", () => {
    render(<DayPicker days={days} value={1} onChange={() => {}} />);

    expect(dayPicker().textContent).toBe("Martedì");
    expect(screen.queryByRole("listbox")).toBeNull();

    openPicker();

    expect(screen.getAllByRole("option").map((option) => option.textContent)).toEqual(days);
    expect(screen.getByRole("option", { name: "Martedì" }).getAttribute("aria-selected")).toBe(
      "true",
    );
  });

  it("reports the index of the picked day", () => {
    const onChange = vi.fn();
    render(<DayPicker days={days} value={0} onChange={onChange} />);

    openPicker();
    fireEvent.click(screen.getByRole("option", { name: "Mercoledì" }));

    expect(onChange).toHaveBeenCalledWith(2);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("closes without reporting a change when the selected day is picked again", () => {
    const onChange = vi.fn();
    render(<DayPicker days={days} value={0} onChange={onChange} />);

    openPicker();
    fireEvent.click(screen.getByRole("option", { name: "Lunedì" }));

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("opens and chooses a day from the keyboard", () => {
    const onChange = vi.fn();
    render(<DayPicker days={days} value={0} onChange={onChange} />);

    fireEvent.keyDown(dayPicker(), { key: "ArrowDown" });
    fireEvent.keyDown(dayPicker(), { key: "ArrowDown" });
    fireEvent.keyDown(dayPicker(), { key: "End" });
    fireEvent.keyDown(dayPicker(), { key: "Home" });
    fireEvent.keyDown(dayPicker(), { key: "ArrowUp" });
    fireEvent.keyDown(dayPicker(), { key: "ArrowDown" });
    fireEvent.keyDown(dayPicker(), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("opens with Space and chooses the active day", () => {
    const onChange = vi.fn();
    render(<DayPicker days={days} value={1} onChange={onChange} />);

    fireEvent.keyDown(dayPicker(), { key: " " });
    fireEvent.keyDown(dayPicker(), { key: " " });

    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("closes on Escape, Tab, a second click, and a click outside", () => {
    render(<DayPicker days={days} value={0} onChange={() => {}} />);

    openPicker();
    fireEvent.keyDown(dayPicker(), { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();

    openPicker();
    fireEvent.keyDown(dayPicker(), { key: "Tab" });
    expect(screen.queryByRole("listbox")).toBeNull();

    openPicker();
    fireEvent.click(dayPicker());
    expect(screen.queryByRole("listbox")).toBeNull();

    openPicker();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("keeps the list open when the pointer stays inside it", () => {
    render(<DayPicker days={days} value={0} onChange={() => {}} />);

    openPicker();
    fireEvent.pointerDown(screen.getByRole("option", { name: "Martedì" }));
    fireEvent.mouseDown(screen.getByRole("listbox"));

    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("chooses a day from an option with the keyboard", () => {
    const onChange = vi.fn();
    render(<DayPicker days={days} value={0} onChange={onChange} />);

    openPicker();
    fireEvent.keyDown(screen.getByRole("option", { name: "Martedì" }), { key: "ArrowDown" });
    fireEvent.keyDown(screen.getByRole("option", { name: "Martedì" }), { key: "Enter" });

    expect(onChange).toHaveBeenCalledWith(1);
  });

  it("ignores unrelated keys", () => {
    render(<DayPicker days={days} value={0} onChange={() => {}} />);

    fireEvent.keyDown(dayPicker(), { key: "Escape" });
    fireEvent.keyDown(dayPicker(), { key: "a" });
    openPicker();
    fireEvent.keyDown(dayPicker(), { key: "a" });
    fireEvent.keyDown(screen.getByRole("option", { name: "Martedì" }), { key: " " });

    expect(screen.queryByRole("listbox")).toBeNull();
  });

  it("uses the current locale for the label", () => {
    setLocale("it");

    render(<DayPicker days={days} value={0} onChange={() => {}} />);

    expect(screen.getByRole("combobox", { name: "Giorno" })).toBeTruthy();
  });
});
