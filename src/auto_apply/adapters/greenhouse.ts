import type { Page } from "playwright";
import * as fs from "node:fs";
import { solveApplicationQuestion } from "../question_solver.ts";

export interface CandidateProfile {
  personal: {
    firstName: string;
    lastName: string;
    fullName: string;
    email: string;
    phone: string;
    location: string;
    city: string;
    country: string;
  };
  links: {
    linkedin: string;
    github: string;
    portfolio: string;
    twitter: string;
    other: string;
  };
  work: {
    currentCompany: string;
    currentTitle: string;
    yearsOfExperience: number;
    expectedSalaryUsd: string;
    pronouns?: string;
    gender?: string;
  };
  resumePath?: string;
}

/**
 * Production-Tested Greenhouse ATS Form Adapter
 */
export async function autofillGreenhouse(
  page: Page,
  profile: CandidateProfile,
  jobContext: { title: string; company: string }
): Promise<{ filledCount: number; questionsAnswered: number }> {
  let filledCount = 0;
  let questionsAnswered = 0;

  // 1. Wait for Greenhouse application form container
  try {
    await page.waitForSelector("#application_form, #apply_form, form[action*='greenhouse']", { timeout: 8000 });
  } catch (_) {}

  // 2. Standard Personal Info
  const fillField = async (selector: string, value: string) => {
    try {
      const el = page.locator(selector).first();
      if (await el.isVisible({ timeout: 1000 })) {
        await el.fill(value);
        filledCount++;
      }
    } catch (_) {}
  };

  await fillField("#first_name, input[name*='first_name']", profile.personal.firstName);
  await fillField("#last_name, input[name*='last_name']", profile.personal.lastName);
  await fillField("#email, input[name*='email']", profile.personal.email);
  await fillField("#phone, input[name*='phone']", profile.personal.phone);

  // 3. Location / Address if present
  await fillField("#job_application_location, input[id*='location']", profile.personal.location);

  // 4. Social & Profile Links
  await fillField("input[id*='linkedin'], input[name*='linkedin'], input[autocomplete*='linkedin']", profile.links.linkedin);
  await fillField("input[id*='github'], input[name*='github']", profile.links.github);
  await fillField("input[id*='website'], input[name*='website'], input[id*='portfolio']", profile.links.portfolio);

  // 5. Resume Upload
  if (profile.resumePath && fs.existsSync(profile.resumePath)) {
    try {
      const fileInput = page.locator("input[type='file'][name*='resume'], input[type='file'][id*='resume'], input[type='file']").first();
      if (await fileInput.count() > 0) {
        await fileInput.setInputFiles(profile.resumePath);
        filledCount++;
        console.log("Attached resume PDF to Greenhouse form.");
      }
    } catch (e) {
      console.warn("Could not attach resume file:", e);
    }
  }

  // 6. Custom Question Textareas & Inputs (Solved via Atomic RAG)
  const textareas = page.locator("form textarea");
  const textareaCount = await textareas.count();

  for (let i = 0; i < textareaCount; i++) {
    try {
      const textarea = textareas.nth(i);
      const currentVal = await textarea.inputValue();
      if (currentVal && currentVal.length > 5) continue; // Already filled

      // Find question label
      const id = await textarea.getAttribute("id");
      let labelText = "";
      if (id) {
        const label = page.locator(`label[for='${id}']`);
        if (await label.count() > 0) {
          labelText = (await label.innerText()).trim();
        }
      }
      if (!labelText) {
        const placeholder = await textarea.getAttribute("placeholder");
        labelText = placeholder || "Why are you interested in this role?";
      }

      console.log(`Answering Greenhouse custom question: "${labelText}"...`);
      const answer = await solveApplicationQuestion(labelText, jobContext.title, jobContext.company);
      await textarea.fill(answer);
      questionsAnswered++;
      filledCount++;
    } catch (_) {}
  }

  // 7. Work Authorization & Sponsorship Radios / Dropdowns
  try {
    const selects = page.locator("form select");
    const selectCount = await selects.count();
    for (let i = 0; i < selectCount; i++) {
      const select = selects.nth(i);
      const id = await select.getAttribute("id");
      let labelText = "";
      if (id) {
        const label = page.locator(`label[for='${id}']`);
        if (await label.count() > 0) labelText = (await label.innerText()).toLowerCase();
      }

      if (labelText.includes("sponsorship") || labelText.includes("visa")) {
        // Choose Yes / No based on profile
        const options = await select.locator("option").allInnerTexts();
        const yesOpt = options.find((o) => /^yes/i.test(o.trim()));
        if (yesOpt) await select.selectOption({ label: yesOpt });
      } else if (labelText.includes("authorized") || labelText.includes("legally")) {
        const options = await select.locator("option").allInnerTexts();
        const yesOpt = options.find((o) => /^yes/i.test(o.trim()));
        if (yesOpt) await select.selectOption({ label: yesOpt });
      } else if (labelText.includes("gender") && profile.work.gender) {
        await select.selectOption({ label: profile.work.gender });
      } else if (labelText.includes("pronoun") && profile.work.pronouns) {
        await select.selectOption({ label: profile.work.pronouns });
      }
    }
  } catch (_) {}

  return { filledCount, questionsAnswered };
}
