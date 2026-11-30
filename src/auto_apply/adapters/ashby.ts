import type { Page } from "playwright";
import * as fs from "node:fs";
import { solveApplicationQuestion } from "../question_solver.ts";
import type { CandidateProfile } from "./greenhouse.ts";

/**
 * Production-Tested Ashby ATS Form Adapter (jobs.ashbyhq.com)
 */
export async function autofillAshby(
  page: Page,
  profile: CandidateProfile,
  jobContext: { title: string; company: string }
): Promise<{ filledCount: number; questionsAnswered: number }> {
  let filledCount = 0;
  let questionsAnswered = 0;

  // 1. If on job description page, scroll or click Apply if needed
  try {
    const applyBtn = page.locator("button:has-text('Apply for this job'), a:has-text('Apply')").first();
    if (await applyBtn.isVisible({ timeout: 2000 })) {
      await applyBtn.click();
    }
  } catch (_) {}

  // 2. Wait for application form
  try {
    await page.waitForSelector("form, [data-qa='application-form'], [class*='applicationForm']", { timeout: 8000 });
  } catch (_) {}

  const fillField = async (selector: string, value: string) => {
    try {
      const el = page.locator(selector).first();
      if (await el.isVisible({ timeout: 1000 })) {
        await el.fill(value);
        filledCount++;
      }
    } catch (_) {}
  };

  // 3. Core Fields
  await fillField("input[name='name'], input[name='fullName'], input[id*='name']", profile.personal.fullName);
  await fillField("input[name='email'], input[type='email']", profile.personal.email);
  await fillField("input[name='phoneNumber'], input[name='phone'], input[type='tel']", profile.personal.phone);

  // 4. Social & Links
  await fillField("input[name*='linkedin'], input[id*='linkedin']", profile.links.linkedin);
  await fillField("input[name*='github'], input[id*='github']", profile.links.github);
  await fillField("input[name*='website'], input[name*='portfolio']", profile.links.portfolio);

  // 5. Resume Upload
  if (profile.resumePath && fs.existsSync(profile.resumePath)) {
    try {
      const fileInput = page.locator("input[type='file']").first();
      if (await fileInput.count() > 0) {
        await fileInput.setInputFiles(profile.resumePath);
        filledCount++;
        console.log("Attached resume PDF to Ashby form.");
      }
    } catch (e) {
      console.warn("Could not attach resume file to Ashby:", e);
    }
  }

  // 6. Custom Question Textareas & Inputs (Solved via Atomic RAG)
  const textareas = page.locator("form textarea");
  const tCount = await textareas.count();

  for (let i = 0; i < tCount; i++) {
    try {
      const textarea = textareas.nth(i);
      const currentVal = await textarea.inputValue();
      if (currentVal && currentVal.length > 5) continue;

      // Find question title
      const parent = textarea.locator("xpath=../.. | xpath=../../..");
      let labelText = (await parent.locator("label, [class*='label'], [class*='title']").first().innerText()).trim();
      if (!labelText) labelText = "Why are you interested in this role?";

      console.log(`Answering Ashby custom question: "${labelText}"...`);
      const answer = await solveApplicationQuestion(labelText, jobContext.title, jobContext.company);
      await textarea.fill(answer);
      questionsAnswered++;
      filledCount++;
    } catch (_) {}
  }

  return { filledCount, questionsAnswered };
}
