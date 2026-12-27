import type { ReactNode } from "react";

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import DayTransition from "./DayTransition";

vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  function ViewTransition({
    enter,
    exit,
    onExit,
    children,
  }: {
    enter?: string;
    exit?: string;
    onExit?: (instance: { old: Element }) => (() => void) | void;
    children: ReactNode;
  }) {
    actual.useEffect(() => {
      const old = document.createElement("div");
      const running = { cancel: vi.fn() };
      old.getAnimations = () => [running as unknown as Animation];
      old.animate = () => ({ cancel() {} }) as unknown as Animation;
      onExit?.({ old })?.();
    });
    return (
      <div data-testid="view-transition" data-enter={enter} data-exit={exit}>
        {children}
      </div>
    );
  }
  return { ...actual, ViewTransition };
});

describe("DayTransition", () => {
  afterEach(() => {
    cleanup();
    delete document.documentElement.dataset.dayDir;
    vi.unstubAllGlobals();
  });

  it("does not animate the first render", () => {
    render(
      <DayTransition value="2026-11-19">
        <p>Thursday</p>
      </DayTransition>,
    );

    const transition = screen.getByTestId("view-transition");
    expect(transition.getAttribute("data-enter")).toBe("none");
    expect(transition.getAttribute("data-exit")).toBe("day-exit");
    expect(document.documentElement.dataset.dayDir).toBeUndefined();
    expect(screen.getByText("Thursday")).toBeTruthy();
  });

  it("uses the forward classes for a later day", () => {
    const { rerender } = render(
      <DayTransition value="2026-11-19">
        <p>Thursday</p>
      </DayTransition>,
    );

    rerender(
      <DayTransition value="2026-11-20">
        <p>Friday</p>
      </DayTransition>,
    );

    const transition = screen.getByTestId("view-transition");
    expect(transition.getAttribute("data-enter")).toBe("day-enter-forward");
    expect(transition.getAttribute("data-exit")).toBe("day-exit");
    expect(document.documentElement.dataset.dayDir).toBe("forward");
    expect(screen.getByText("Friday")).toBeTruthy();
  });

  it("uses the back classes for an earlier day", () => {
    const { rerender } = render(
      <DayTransition value={2}>
        <p>Wednesday</p>
      </DayTransition>,
    );

    rerender(
      <DayTransition value={1}>
        <p>Tuesday</p>
      </DayTransition>,
    );

    const transition = screen.getByTestId("view-transition");
    expect(transition.getAttribute("data-enter")).toBe("day-enter-back");
    expect(transition.getAttribute("data-exit")).toBe("day-exit");
    expect(document.documentElement.dataset.dayDir).toBe("back");
    expect(screen.getByText("Tuesday")).toBeTruthy();
  });

  it("skips the exit slide when reduced motion is on", () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
    }));
    const { rerender } = render(
      <DayTransition value="2026-11-19">
        <p>Thursday</p>
      </DayTransition>,
    );

    rerender(
      <DayTransition value="2026-11-20">
        <p>Friday</p>
      </DayTransition>,
    );

    expect(screen.getByText("Friday")).toBeTruthy();
  });
});
