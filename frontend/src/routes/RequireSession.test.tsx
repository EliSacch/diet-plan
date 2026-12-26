import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../api/client";
import { setLocale } from "../i18n";
import { axiosFailure } from "../test/http";

import App from "../App";

describe("RequireSession", () => {
  beforeEach(() => {
    setLocale("en");
  });

  afterEach(() => {
    cleanup();
    window.history.pushState({}, "", "/");
    vi.restoreAllMocks();
  });

  it.each(["/profile", "/weekly-plan"])("redirects %s home when signed out", async (path) => {
    window.history.pushState({}, "", path);
    vi.spyOn(api, "get").mockRejectedValue(axiosFailure(401, { code: "UNAUTHORIZED" }));

    render(<App />);

    expect(await screen.findByRole("link", { name: "Sign in with Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });
});
