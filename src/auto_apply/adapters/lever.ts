import type { Page } from "playwright";
import * as fs from "node:fs";
import { solveApplicationQuestion } from "../question_solver.ts";
import type { CandidateProfile } from "./greenhouse.ts";

/**
 * Production-Tested Lever ATS Form Adapter (jobs.lever.co)
 */
export async function autofillLever(
  page: Page,
  profile: CandidateProfile,
  jobContext: { title: string; company: string }
): Promise<{ filledCount: number; questionsAnswered: number }> {
  let filledCount = 0;
  let questionsAnswered = 0;

  // 1. If on job view page, click "Apply for this job" button to open form
  try {
    const applyBtn = page.locator("a[data-qa='show-page-apply'], a.postings-btn, a:has-text('Apply for this job')").first();
    if (await applyBtn.isVisible({ timeout: 2000 })) {
      await applyBtn.click();
      await page.waitForLoadState("domcontentloaded");
    }
  } catch (_) {}

  // 2. Wait for application form
  try {
    await page.waitForSelector("form#application-form, .application-form", { timeout: 8000 });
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

  // 3. Core Personal Info
  await fillField("input[name='name']", profile.personal.fullName);
  await fillField("input[name='email']", profile.personal.email);
  await fillField("input[name='phone']", profile.personal.phone);
  await fillField("input[name='org']", profile.work.currentCompany);

  // 4. Social & Portfolio Links
  await fillField("input[name='urls[LinkedIn]']", profile.links.linkedin);
  await fillField("input[name='urls[GitHub]']", profile.links.github);
  await fillField("input[name='urls[Portfolio]'], input[name='urls[Other]']", profile.links.portfolio);
  await fillField("input[name='urls[Twitter]']", profile.links.twitter);

  // 5. Resume Upload
  if (profile.resumePath && fs.existsSync(profile.resumePath)) {
    try {
      const fileInput = page.locator("input[type='file'][name='resume'], input[type='file']").first();
      if (await fileInput.count() > 0) {
        await fileInput.setInputFiles(profile.resumePath);
        filledCount++;
        console.log("Attached resume PDF to Lever form.");
      }
    } catch (e) {
      console.warn("Could not attach resume file to Lever:", e);
    }
  }

  // 6. Additional Information / Cover Letter Textarea
  try {
    const commentsEl = page.locator("textarea[name='comments']").first();
    if (await commentsEl.isVisible({ timeout: 1000 })) {
      const currentVal = await commentsEl.inputValue();
      if (!currentVal) {
        const coverNote = await solveApplicationQuestion(
          "Briefly explain your background, core full-stack stack, and why you are a great match for this role.",
          jobContext.title,
          jobContext.company
        );
        await commentsEl.fill(coverNote);
        filledCount++;
        questionsAnswered++;
      }
    }
  } catch (_) {}

  // 7. Custom Questions in `ul.application-questions`
  const questionItems = page.locator("ul.application-questions li, .application-question");
  const qCount = await questionItems.count();

  for (let i = 0; i < qCount; i++) {
    try {
      const item = questionItems.nth(i);
      const labelText = (await item.locator(".text, label, .application-label").first().innerText()).trim();

      // Check for textarea
      const textarea = item.locator("textarea");
      if (await textarea.count() > 0 && await textarea.isVisible()) {
        const currentVal = await textarea.inputValue();
        if (!currentVal) {
          console.log(`Answering Lever custom question: "${labelText}"...`);
          const answer = await solveApplicationQuestion(labelText, jobContext.title, jobContext.company);
          await textarea.fill(answer);
          filledCount++;
          questionsAnswered++;
        }
      }

      // Check for text input
      const input = item.locator("input[type='text']");
      if (await input.count() > 0 && await input.isVisible()) {
        const currentVal = await input.inputValue();
        if (!currentVal) {
          const l = labelText.toLowerCase();
          if (l.includes("salary") || l.includes("compensation")) {
            await input.fill(profile.work.expectedSalaryUsd);
          } else if (l.includes("notice") || l.includes("start")) {
            await input.fill("Immediate / 2 weeks");
          } else if (l.includes("location") || l.includes("reside")) {
            await input.fill(profile.personal.location);
          } else if (l.includes("years")) {
            await input.fill(String(profile.work.yearsOfExperience));
          }
          filledCount++;
        }
      }
    } catch (_) {}
  }

  return { filledCount, questionsAnswered };
}
