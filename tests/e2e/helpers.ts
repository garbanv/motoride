import { expect, type Page } from "@playwright/test";

/** Visible field by label (streamed Suspense content can briefly leave a hidden duplicate). */
export const field = (page: Page, label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true });

export const E2E_DOMAIN = "e2e.test.local";
export const PASSWORD = "e2e-password-123";

export function uniqueUser() {
  const id = Math.random().toString(36).slice(2, 8);
  return { username: `e2e_${id}`, displayName: `E2E ${id}`, email: `e2e_${id}@${E2E_DOMAIN}` };
}

export async function register(page: Page, u = uniqueUser()) {
  await page.goto("/register");
  await field(page, "Display name").fill(u.displayName);
  await field(page, "Username").fill(u.username);
  await field(page, "Email").fill(u.email);
  await field(page, "Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  return u;
}

/** Latest Mailpit message to `to` (Mailpit API on the docker-compose port). */
export async function latestMailTo(to: string): Promise<string> {
  for (let i = 0; i < 20; i++) {
    const res = await fetch(`http://localhost:8026/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const data = (await res.json()) as { messages: { ID: string }[] };
    if (data.messages?.length) {
      const msg = await fetch(`http://localhost:8026/api/v1/message/${data.messages[0]!.ID}`).then((r) => r.json());
      return msg.Text as string;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No email to ${to}`);
}
