import type { Page, Frame } from "playwright";
import * as fs from "node:fs";
import { solveApplicationQuestion } from "../auto_apply/question_solver.ts";
import type { CandidateProfile } from "../auto_apply/adapters/greenhouse.ts";

export interface FormFillResult {
  fieldsFilled: number;
  questionsAnswered: number;
  resumeAttached: boolean;
  frameFound: boolean;
}

/**
 * Intelligent Semantic Form Filler that discovers and fills inputs across frames & shadow DOM
 */
export async function autofillFormIntelligently(
  page: Page,
  profile: CandidateProfile,
  jobContext: { title: string; company: string; tailoredResumePdf?: string }
): Promise<FormFillResult> {
  let fieldsFilled = 0;
  let questionsAnswered = 0;
  let resumeAttached = false;

  // 1. Reveal Form: If on a landing page, click "Apply" / "Apply for this job"
  try {
    const applyButtons = page.locator(
      "button:has-text('Apply'), a:has-text('Apply for this job'), a:has-text('Apply Now'), a.postings-btn, [data-qa='show-page-apply'], [data-qa='apply-button']"
    );
    if (await applyButtons.first().isVisible({ timeout: 2000 })) {
      console.log("Clicking 'Apply' button to open application form...");
      await applyButtons.first().click();
      await page.waitForTimeout(1500);
    }
  } catch (_) {}

  // 2. Collect all active frames (main page + embedded iframes like Greenhouse)
  const frames: Frame[] = page.frames();

  for (const frame of frames) {
    try {
      // --- A. Text Inputs ---
      const inputs = frame.locator("input:not([type='hidden']):not([type='submit']):not([type='button']):not([type='file'])");
      const inputCount = await inputs.count();

      for (let i = 0; i < inputCount; i++) {
        try {
          const input = inputs.nth(i);
          if (!(await input.isVisible())) continue;

          const currentVal = await input.inputValue();
          if (currentVal && currentVal.length > 0) continue; // Already has text

          // Extract all semantic cues for this input
          const id = (await input.getAttribute("id")) || "";
          const name = (await input.getAttribute("name")) || "";
          const placeholder = (await input.getAttribute("placeholder")) || "";
          const ariaLabel = (await input.getAttribute("aria-label")) || "";
          const autocomplete = (await input.getAttribute("autocomplete")) || "";

          let labelText = "";
          if (id) {
            const labelEl = frame.locator(`label[for='${id}']`);
            if (await labelEl.count() > 0) {
              labelText = (await labelEl.first().innerText()).trim();
            }
          }
          if (!labelText) {
            // Check parent or preceding text
            const parent = input.locator("xpath=.. | xpath=../..");
            labelText = (await parent.innerText().catch(() => "")) || "";
          }

          const combinedDescriptor = `${id} ${name} ${placeholder} ${ariaLabel} ${autocomplete} ${labelText}`.toLowerCase();

          // Field Matching Rules
          if (/\b(first[_\s-]?name|given[_\s-]?name|forename)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.firstName);
            fieldsFilled++;
          } else if (/\b(last[_\s-]?name|family[_\s-]?name|surname)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.lastName);
            fieldsFilled++;
          } else if (/\b(full[_\s-]?name|name)\b/i.test(combinedDescriptor) && !/company|school|user|file/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.fullName);
            fieldsFilled++;
          } else if (/\b(email|e-mail)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.email);
            fieldsFilled++;
          } else if (/\b(phone|mobile|tel|contact[_\s-]?number)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.phone);
            fieldsFilled++;
          } else if (/\b(linkedin|linked[_\s-]?in)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.links.linkedin);
            fieldsFilled++;
          } else if (/\b(github|git)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.links.github);
            fieldsFilled++;
          } else if (/\b(portfolio|website|personal[_\s-]?site|web[_\s-]?page|urls\[other\])\b/i.test(combinedDescriptor)) {
            await input.fill(profile.links.portfolio);
            fieldsFilled++;
          } else if (/\b(twitter|x\.com)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.links.twitter);
            fieldsFilled++;
          } else if (/\b(location|city|residence|address|where are you based)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.personal.location);
            fieldsFilled++;
          } else if (/\b(salary|compensation|rate|expected|desired)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.work.expectedSalaryUsd || "Open / Competitive");
            fieldsFilled++;
          } else if (/\b(notice[_\s-]?period|start[_\s-]?date|availability)\b/i.test(combinedDescriptor)) {
            await input.fill("Immediate / 2 weeks");
            fieldsFilled++;
          } else if (/\b(company|current[_\s-]?employer|organization|org)\b/i.test(combinedDescriptor)) {
            await input.fill(profile.work.currentCompany || "Independent / Stealth");
            fieldsFilled++;
          }
        } catch (_) {}
      }

      // --- B. Resume File Uploads ---
      const resumePdfToUpload =
        jobContext.tailoredResumePdf && fs.existsSync(jobContext.tailoredResumePdf)
          ? jobContext.tailoredResumePdf
          : profile.resumePath;

      if (resumePdfToUpload && fs.existsSync(resumePdfToUpload)) {
        const fileInputs = frame.locator("input[type='file']");
        const fileCount = await fileInputs.count();
        for (let f = 0; f < fileCount; f++) {
          try {
            const fi = fileInputs.nth(f);
            await fi.setInputFiles(resumePdfToUpload);
            resumeAttached = true;
            fieldsFilled++;
            console.log(`📎 Attached Resume PDF (${resumePdfToUpload}) to form input.`);
          } catch (e) {
            console.warn("Could not attach resume file:", e);
          }
        }
      }

      // --- C. Custom Question Textareas (Deep Atomic RAG) ---
      const textareas = frame.locator("textarea");
      const textareaCount = await textareas.count();

      for (let t = 0; t < textareaCount; t++) {
        try {
          const textarea = textareas.nth(t);
          if (!(await textarea.isVisible())) continue;

          const currentVal = await textarea.inputValue();
          if (currentVal && currentVal.length > 5) continue;

          // Find question title
          let labelText = "";
          const id = (await textarea.getAttribute("id")) || "";
          if (id) {
            const labelEl = frame.locator(`label[for='${id}']`);
            if (await labelEl.count() > 0) labelText = (await labelEl.first().innerText()).trim();
          }
          if (!labelText) {
            const parent = textarea.locator("xpath=.. | xpath=../.. | xpath=../../..");
            labelText = (await parent.innerText().catch(() => "")) || "";
          }
          if (!labelText) {
            labelText = (await textarea.getAttribute("placeholder")) || "Why are you a strong fit for this role?";
          }

          // Clean label
          labelText = labelText.split("\n")[0].trim();
          if (labelText.length > 4) {
            console.log(`\n🧠 Solving Application Question via Atomic RAG: "${labelText}"...`);
            const answer = await solveApplicationQuestion(labelText, jobContext.title, jobContext.company);
            await textarea.fill(answer);
            questionsAnswered++;
            fieldsFilled++;
            console.log(`✨ Answer filled (${answer.slice(0, 80)}...)`);
          }
        } catch (_) {}
      }

      // --- D. Dropdowns & Selects (Work Auth, Visa, Pronouns) ---
      const selects = frame.locator("select");
      const selectCount = await selects.count();

      for (let s = 0; s < selectCount; s++) {
        try {
          const select = selects.nth(s);
          if (!(await select.isVisible())) continue;

          const parentText = (await select.locator("xpath=.. | xpath=../..").innerText().catch(() => "")).toLowerCase();
          const options = await select.locator("option").allInnerTexts();

          if (parentText.includes("authorized") || parentText.includes("legally")) {
            const yesOpt = options.find((o) => /^yes/i.test(o.trim()));
            if (yesOpt) await select.selectOption({ label: yesOpt });
          } else if (parentText.includes("sponsorship") || parentText.includes("visa")) {
            const yesOpt = options.find((o) => /^yes/i.test(o.trim()));
            if (yesOpt) await select.selectOption({ label: yesOpt });
          } else if (parentText.includes("gender") && profile.work.gender) {
            await select.selectOption({ label: profile.work.gender }).catch(() => {});
          } else if (parentText.includes("pronoun") && profile.work.pronouns) {
            await select.selectOption({ label: profile.work.pronouns }).catch(() => {});
          }
        } catch (_) {}
      }
    } catch (_) {}
  }

  return {
    fieldsFilled,
    questionsAnswered,
    resumeAttached,
    frameFound: frames.length > 0,
  };
}
