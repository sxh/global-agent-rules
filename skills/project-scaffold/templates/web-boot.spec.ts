import { expect, test } from "@playwright/test";

/**
 * The browser gate's one contract: the built client boots and renders a real
 * screen. Provenance: adopted from rpg_combat_tool (2026-12-05).
 *
 * Replace the heading and labels with the first screen a signed-out visitor
 * sees (for example the sign-in form). Abort any third-party asset requests so
 * the gate stays hermetic; keep the page-error capture in the failure message,
 * because "the screen never appeared" is the symptom and the throw is the cause.
 */
test("the built app boots and renders its first screen", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.route("https://fonts.gstatic.com/**", (route) => route.abort());

    await page.goto("/");

    await expect(
        page.getByRole("heading", { level: 1, name: "Sign in" }),
        `the page threw before rendering: ${errors.join(" | ")}`,
    ).toBeVisible();
    await expect(page.getByLabel("Email")).toBeVisible();
    await expect(page.getByLabel("Password")).toBeVisible();
    expect(errors).toEqual([]);
});
