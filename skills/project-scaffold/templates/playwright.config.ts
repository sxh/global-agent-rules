import { defineConfig, devices } from "@playwright/test";

/**
 * The browser gate: the built client must boot and render in a real browser.
 *
 * Provenance: adopted from rpg_combat_tool (2026-12-05). The jsdom suite runs
 * components in Node, where a Node-style `global` exists and the page never
 * mounts for real; this loads the production build and fails on a page error or
 * a screen that never appears.
 *
 * Adjust port, preview command and the baseURL to the project's build. The
 * preview must serve the production build, not the dev server.
 */
export default defineConfig({
    testDir: "./e2e",
    timeout: 30_000,
    forbidOnly: true,
    reporter: [["list"]],
    use: {
        baseURL: "http://localhost:4173",
        ...devices["Desktop Chrome"],
    },
    webServer: {
        command: "npx --no-install vite preview --port 4173 --strictPort",
        url: "http://localhost:4173",
        reuseExistingServer: false,
        timeout: 60_000,
    },
});
