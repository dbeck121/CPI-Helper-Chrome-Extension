// Interactive playback in an isolated temporary profile. All requests use the same routes as check.mjs.
import { launch } from "./browser.mjs";

const smoke = process.argv.includes("--smoke");
if (!smoke) process.env.MIM_HEADED = "1";
const { context, page, state } = await launch();
state.build = { Invoice: ["FAIL"], Ship: ["DEPLOYING", "SUCCESS"] };
state.readOnly = "Refund";
state.designs.find((d) => d.Id === "Audit").Name = "Audit notifications";
try {
  await page.locator("#__more_plugins").click();
  await page.locator('label[for="cpiHelper_popup_plugins-multiIflowManager"]').click();
  await page.locator(".cpiHelper_confirm_modal .approve").click();
  const button = page.locator("#cpiHelperToolbarPlugin--multiIflowManager");
  await button.waitFor({ timeout: 15000 });
  await page.keyboard.press("Escape");
  await button.click();
  await page.locator(".multiIflowManager tbody tr").first().waitFor();
  console.log("Offline demo ready. Ship deploys, Invoice fails its build, Refund has read-only log settings. Close this browser tab to exit.");
  if (!smoke) await page.waitForEvent("close", { timeout: 0 });
} finally {
  await context.close();
}
