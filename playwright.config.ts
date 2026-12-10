import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests/e2e", use: { baseURL: "http://localhost:3100" },
  webServer: {
    command: "npm run start -- --port 3100", url: "http://localhost:3100/login",
    reuseExistingServer: false,
    env: { APP_ORIGIN: "http://localhost:3100", GOOGLE_OAUTH_CLIENT_ID: "", GOOGLE_OAUTH_CLIENT_SECRET: "", AUTH_SESSION_SECRET: "", OWNER_GOOGLE_SUB: "", OWNER_USER_ID: "" },
  },
});
