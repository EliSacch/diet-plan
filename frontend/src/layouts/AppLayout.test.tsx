import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { setLocale } from "../i18n";
import { axiosFailure, axiosResponse } from "../test/http";

import App from "../App";

import { en } from "../i18n/locales/en";

function mockSignedIn() {
  vi.spyOn(api, "get").mockImplementation((url: string) => {
    if (url === "/api/profile") {
      return Promise.resolve(axiosResponse({ id: 1, email: "ada@example.com" }));
    }
    if (url === "/api/diet-plans/active") {
      return Promise.reject(axiosFailure(404, { code: "NOT_FOUND" }));
    }
    return Promise.reject(new Error(`Unexpected ${url}`));
  });
}

describe("AppLayout", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    cleanup();
    window.history.pushState({}, "", "/");
    vi.restoreAllMocks();
  });

  it("keeps the navigation while a tab change replaces the page", async () => {
    mockSignedIn();

    render(<App />);

    expect(await screen.findByRole("heading", { name: en.labels.HOME, level: 1 })).toBeTruthy();
    const navigation = screen.getByRole("navigation", { name: en.labels.MAIN_NAVIGATION });
    expect(screen.getByRole("link", { name: "DietPlan" })).toBeTruthy();

    fireEvent.click(screen.getByRole("link", { name: en.labels.WEEKLY_PLAN }));

    expect(
      await screen.findByRole("heading", { name: en.labels.WEEKLY_PLAN, level: 1 }),
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: en.labels.HOME, level: 1 })).toBeNull();
    expect(screen.getByRole("navigation", { name: en.labels.MAIN_NAVIGATION })).toBe(navigation);
    expect(screen.getByRole("link", { name: "DietPlan" })).toBeTruthy();
  });

  it("shows the sign-in screen without the navigation when signed out", async () => {
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(401, { code: "UNAUTHORIZED" }));

    render(<App />);

    expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: en.labels.MAIN_NAVIGATION })).toBeNull();
  });
});
