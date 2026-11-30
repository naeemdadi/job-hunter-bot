import { chromium, type Browser, type Page } from "playwright";
import * as fs from "node:fs/promises";
import { jobDb } from "../database.ts";
import { CANDIDATE_PROFILE_PATH } from "../paths.ts";
import { type CandidateProfile } from "./adapters/greenhouse.ts";
import { detectAttentionBlockers, handleAttentionBlocker } from "./attention_guard.ts";
import { researchCompanyIntel } from "../agent/company_researcher.ts";
import { generateTailoredApplication } from "../agent/resume_tailorer.ts";
import {
  extractFormFieldsFromPage,
  planAndSolveFormWithAgent,
  executeAgentDecisions,
} from "../agent/form_agent.ts";

async function loadCandidateProfile(): Promise<CandidateProfile> {
  const raw = await fs.readFile(CANDIDATE_PROFILE_PATH, "utf-8");
  return JSON.parse(raw);
}

export type AtsPlatform = "greenhouse" | "lever" | "ashby" | "generic";

export function detectAtsPlatform(url: string): AtsPlatform {
  const l = url.toLowerCase();
  if (l.includes("greenhouse.io") || l.includes("grnh.se")) return "greenhouse";
  if (l.includes("lever.co")) return "lever";
  if (l.includes("ashbyhq.com")) return "ashby";
  return "generic";
}

export async function runAutoApply(jobId: number, options: { headless?: boolean; autoSubmit?: boolean } = {}) {
  const job = jobDb.getJobById(jobId);
  if (!job) {
    throw new Error(`Job ID ${jobId} not found in database.`);
  }

  const url = job.applyLink;
  if (!url) {
    throw new Error(`Job ID ${jobId} does not have a valid apply link.`);
  }

  const profile = await loadCandidateProfile();
  const platform = detectAtsPlatform(url);

  console.log(`\n==================================================`);
  console.log(`🚀 Launching Agentic Job Application Engine`);
  console.log(`🏢 Company: ${job.company}`);
  console.log(`💼 Title: ${job.jobTitle}`);
  console.log(`🌐 ATS Platform Detected: ${platform.toUpperCase()}`);
  console.log(`🔗 URL: ${url}`);
  console.log(`==================================================\n`);

  // 1. Research Company Intelligence & Leadership Vision
  console.log(`🔍 [1/3] Researching ${job.company} vision, product architecture & engineering focus...`);
  const companyIntel = await researchCompanyIntel(job.company, job.snippetSummary || "");
  console.log(`   - Core Product: ${companyIntel.coreProduct}`);
  console.log(`   - Tech Focus: ${companyIntel.techFocus.join(", ")}`);

  // 2. Generate Tailored LaTeX Resume PDF & Cover Letter
  console.log(`\n📄 [2/3] Generating tailored LaTeX resume & cover letter (Tectonic)...`);
  const tailoredPackage = await generateTailoredApplication(
    job.company,
    job.jobTitle,
    job.snippetSummary || "",
    job.prosCons || ""
  );
  console.log(`   - Tailored Resume: ${tailoredPackage.tailoredResumePdfPath}`);

  // 3. Launch Playwright with Human-in-the-Loop Browser
  console.log(`\n🤖 [3/3] Launching Chrome to fill form & solve custom questions...`);
  const browser: Browser = await chromium.launch({
    headless: options.headless ?? false,
    slowMo: 40,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
  });

  const page: Page = await context.newPage();

  try {
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 35000 });
    await page.waitForTimeout(1500);

    // Safety: Check for Attention Blockers (CAPTCHA, Login, MFA)
    const initialBlocker = await detectAttentionBlockers(page);
    if (initialBlocker) {
      await handleAttentionBlocker(page, initialBlocker);
    }

    // 4. Extract all interactive form controls across all frames & shadow DOM
    console.log(`📋 [Agent] Extracting interactive form structure from page...`);
    const { fields, frames } = await extractFormFieldsFromPage(page);
    console.log(`   - Found ${fields.length} interactive fields across ${frames.length} frame(s).`);

    // 5. Autonomous Planning & Question Reasoning with full Knowledge Base
    console.log(`🧠 [Agent] Planning field actions and synthesizing custom answers via Knowledge Base...`);
    const decisions = await planAndSolveFormWithAgent(fields, profile, {
      title: job.jobTitle,
      company: job.company,
      tailoredResumePdfPath: tailoredPackage.tailoredResumePdfPath,
    });

    // 6. Playwright Execution of Agent Decisions
    console.log(`🤖 [Agent] Executing ${decisions.length} form decisions in browser...`);
    const executionResult = await executeAgentDecisions(
      page,
      fields,
      frames,
      decisions,
      tailoredPackage.tailoredResumePdfPath
    );

    // Record application in durable SQLite ledger
    jobDb.recordApplicationLedger({
      jobId,
      company: job.company,
      jobTitle: job.jobTitle,
      applyUrl: url,
      portal: platform,
      fieldsFilled: executionResult.fieldsFilled,
      questionsAnswered: executionResult.questionsAnswered,
      submissionMode: options.autoSubmit ? "routine-auto" : "review-each",
      outcome: "applied",
      outcomeNotes: `Tailored resume attached: ${tailoredPackage.tailoredResumePdfPath}`,
    });

    console.log(`\n==================================================`);
    console.log(`✅ Application Package Ready & Filled in Browser!`);
    console.log(`   - Fields Filled: ${executionResult.fieldsFilled}`);
    console.log(`   - Custom Questions Solved: ${executionResult.questionsAnswered}`);
    console.log(`   - Resume Attached: ${executionResult.resumeAttached ? "✅ Yes (Tailored PDF)" : "⚠️ Manual upload required"}`);
    console.log(`   - Tailored Resume Path: ${tailoredPackage.tailoredResumePdfPath}`);
    console.log(`==================================================\n`);
    console.log(`==================================================\n`);
    console.log(`👀 Chrome window is active for your quick 2-second visual review & submit.`);

    if (options.autoSubmit) {
      console.log("Submitting application automatically...");
      const submitBtn = page.locator("button[type='submit'], input[type='submit'], #submit_app, #btn-submit, [data-qa='submit-application']").first();
      if (await submitBtn.isVisible()) {
        await submitBtn.click();
        await page.waitForTimeout(3000);
        jobDb.updateApplicationStatus(jobId, "APPLIED", `Auto-applied on ${new Date().toLocaleDateString()}`);
      }
    }

    return {
      success: true,
      jobId,
      platform,
      fieldsFilled: executionResult.fieldsFilled,
      questionsAnswered: executionResult.questionsAnswered,
      tailoredPdf: tailoredPackage.tailoredResumePdfPath,
    };
  } catch (err: any) {
    console.error("Auto-apply error:", err);
    throw err;
  }
}
