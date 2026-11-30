import type { Page, Frame } from "playwright";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { CandidateProfile } from "../auto_apply/adapters/greenhouse.ts";
import { callAntigravityAgent } from "./antigravity_client.ts";
import { kbDir } from "../paths.ts";

export interface ExtractedFormField {
  fieldId: number;
  frameIndex: number;
  tagName: "input" | "textarea" | "select";
  type: string;
  id: string;
  name: string;
  label: string;
  placeholder: string;
  ariaLabel: string;
  options?: string[];
  currentValue: string;
}

export interface AgentFieldDecision {
  fieldId: number;
  action: "fill" | "select" | "check" | "upload" | "skip";
  value: string;
  reasoning?: string;
}

const KB_DIRS = ["sage-n2", "herokit-builder", "insomanager", "amex-perks", "pawlyclinic", "vouchkart"];

/**
 * Loads all contributions-kb atoms into a consolidated knowledge context
 */
async function loadFullKnowledgeBaseContext(): Promise<string> {
  const kb = kbDir();
  let fullKb = "";
  for (const dir of KB_DIRS) {
    try {
      const files = await fs.readdir(path.join(kb, dir));
      for (const file of files) {
        if (file.endsWith(".md") && file !== "index.md" && file !== "OVERVIEW.md") {
          const content = await fs.readFile(path.join(kb, dir, file), "utf-8");
          fullKb += `\n\n--- PROJECT ATOM: ${dir}/${file} ---\n${content.slice(0, 2500)}`;
        }
      }
    } catch (_) {}
  }
  return fullKb;
}

/**
 * Extracts all interactive form fields from the live page across all frames
 */
export async function extractFormFieldsFromPage(page: Page): Promise<{ fields: ExtractedFormField[]; frames: Frame[] }> {
  // First, if there is an "Apply" button on a job description page, click it to reveal form
  try {
    const applyBtn = page.locator("button:has-text('Apply'), a:has-text('Apply for this job'), a:has-text('Apply Now'), a.postings-btn, [data-qa='show-page-apply'], [data-qa='apply-button']").first();
    if (await applyBtn.isVisible({ timeout: 1500 })) {
      console.log("Clicking 'Apply' button to reveal application form...");
      await applyBtn.click();
      await page.waitForTimeout(1500);
    }
  } catch (_) {}

  const frames = page.frames();
  const allFields: ExtractedFormField[] = [];
  let globalId = 0;

  for (let frameIdx = 0; frameIdx < frames.length; frameIdx++) {
    const frame = frames[frameIdx];
    try {
      const fieldsInFrame: Omit<ExtractedFormField, "frameIndex">[] = await frame.evaluate(() => {
        const results: any[] = [];
        const elements = document.querySelectorAll("input, textarea, select");

        elements.forEach((el) => {
          const tag = el.tagName.toLowerCase();
          const type = (el.getAttribute("type") || (tag === "textarea" ? "textarea" : tag === "select" ? "select" : "text")).toLowerCase();

          // Skip invisible / hidden controls
          if (type === "hidden" || type === "submit" || type === "button" || type === "reset") return;
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 && rect.height === 0) return;

          const id = el.getAttribute("id") || "";
          const name = el.getAttribute("name") || "";
          const placeholder = el.getAttribute("placeholder") || "";
          const ariaLabel = el.getAttribute("aria-label") || "";

          // Extract nearest label or parent heading
          let label = "";
          if (id) {
            const labelEl = document.querySelector(`label[for="${id}"]`);
            if (labelEl) label = labelEl.textContent || "";
          }
          if (!label) {
            const parentLabel = el.closest("label");
            if (parentLabel) label = parentLabel.textContent || "";
          }
          if (!label) {
            const container = el.closest(".field, .form-group, .application-question, [data-qa='question'], div");
            if (container) {
              const textEl = container.querySelector("label, .label, .text, [class*='label'], [class*='title'], h3, h4, span");
              if (textEl) label = textEl.textContent || "";
            }
          }

          // Options for select elements
          let options: string[] = [];
          if (tag === "select") {
            const optElements = el.querySelectorAll("option");
            optElements.forEach((o) => {
              const val = o.textContent?.trim();
              if (val) options.push(val);
            });
          }

          const currentValue = (el as HTMLInputElement).value || "";

          results.push({
            tagName: tag,
            type,
            id,
            name,
            label: label.replace(/\s+/g, " ").trim(),
            placeholder,
            ariaLabel,
            options,
            currentValue,
          });
        });

        return results;
      });

      for (const f of fieldsInFrame) {
        allFields.push({
          ...f,
          fieldId: globalId++,
          frameIndex: frameIdx,
        });
      }
    } catch (_) {}
  }

  return { fields: allFields, frames };
}

/**
 * Autonomous Form Agent that reasons across all fields and plans high-accuracy answers
 */
export async function planAndSolveFormWithAgent(
  fields: ExtractedFormField[],
  profile: CandidateProfile,
  jobContext: { title: string; company: string; tailoredResumePdfPath: string }
): Promise<AgentFieldDecision[]> {
  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required for the Form Agent.");
  }

  const kbContext = await loadFullKnowledgeBaseContext();

  const systemPrompt = `
You are the Autonomous Job Application Agent for Senior Full Stack Engineer (Naeem Dadi).
Your goal is to inspect every extracted field from a real job application form and generate the exact action and value to fill.

Candidate Profile:
- Full Name: ${profile.personal.fullName} (First: ${profile.personal.firstName}, Last: ${profile.personal.lastName})
- Email: ${profile.personal.email}
- Phone: ${profile.personal.phone}
- Location: ${profile.personal.location} (City: ${profile.personal.city}, Country: ${profile.personal.country})
- LinkedIn: ${profile.links.linkedin}
- GitHub: ${profile.links.github}
- Portfolio: ${profile.links.portfolio}
- Twitter/X: ${profile.links.twitter}
- Current Title / Company: ${profile.work.currentTitle} (${profile.work.currentCompany})
- Experience: ${profile.work.yearsOfExperience} years
- Work Authorization: Authorized to work in India & Remote Worldwide. Requires visa sponsorship for US/UK relocations.
- Desired Salary: ${profile.work.expectedSalaryUsd || "$100,000 - $130,000 USD / year"}
- Notice Period: Immediate / 2 weeks

Rules for Decisions:
1. Standard Personal Info: Map accurately to candidate profile.
2. File Uploads (Resume/CV): Set action="upload", value="RESUME_FILE".
3. Custom Technical / Open-Ended Questions (e.g. "Tell us about a hard problem", "Why this role?"):
   - Set action="fill".
   - Use the verified Knowledge Base Atoms to write a grounded, 2-3 sentence senior engineer answer.
   - ZERO CORPORATE FLUFF: No "thrilled", "passionate", "excited", "synergy", "spearheaded". Citing real metrics and real systems.
4. Select / Dropdowns / Radios:
   - For Work Authorization: choose "Yes" or option matching authorized.
   - For Visa Sponsorship: choose "Yes" or option matching require sponsorship.
   - For Gender/Pronouns: choose "Male" / "He/Him".
   - Set action="select" and value=exact matching option string from the field's options list.
5. If a field is already filled or unknown/unneeded, set action="skip".

Respond strictly with valid JSON with a "decisions" array:
{
  "decisions": [
    { "fieldId": 0, "action": "fill", "value": "Naeem", "reasoning": "First name" },
    { "fieldId": 1, "action": "upload", "value": "RESUME_FILE", "reasoning": "Resume PDF upload" }
  ]
}
`;

  const userPrompt = `
Company: ${jobContext.company}
Role: ${jobContext.title}

Form Fields Extracted from Page (${fields.length} fields):
${JSON.stringify(
  fields.map((f) => ({
    fieldId: f.fieldId,
    tag: f.tagName,
    type: f.type,
    label: f.label,
    placeholder: f.placeholder,
    ariaLabel: f.ariaLabel,
    name: f.name,
    id: f.id,
    options: f.options?.slice(0, 10),
    currentValue: f.currentValue,
  })),
  null,
  2
)}

Knowledge Base Atoms Context:
${kbContext}
`;

  const agentRes = await callAntigravityAgent(systemPrompt, userPrompt);
  let cleanedOutput = agentRes.output.replace(/```json/gi, "").replace(/```/g, "").trim();
  const jsonMatch = cleanedOutput.match(/\{[\s\S]*\}/);
  if (jsonMatch) cleanedOutput = jsonMatch[0];

  const parsed = JSON.parse(cleanedOutput);
  return parsed.decisions || [];
}

function escapeCss(str: string): string {
  if (!str) return "";
  return str.replace(/([!"#$%&'()*+,.\/:;<=>?@[\\\]^`{|}~])/g, "\\$1");
}

/**
 * Executes the planned form decisions inside Playwright
 */
export async function executeAgentDecisions(
  page: Page,
  fields: ExtractedFormField[],
  frames: Frame[],
  decisions: AgentFieldDecision[],
  tailoredResumePdfPath: string
): Promise<{ fieldsFilled: number; questionsAnswered: number; resumeAttached: boolean }> {
  let fieldsFilled = 0;
  let questionsAnswered = 0;
  let resumeAttached = false;

  for (const dec of decisions) {
    if (dec.action === "skip" || !dec.value) continue;

    const field = fields.find((f) => f.fieldId === dec.fieldId);
    if (!field) continue;

    const frame = frames[field.frameIndex] || page.mainFrame();

    try {
      let selector = "";
      if (field.id) selector = `#${escapeCss(field.id)}`;
      else if (field.name) selector = `[name="${escapeCss(field.name)}"]`;
      else if (field.placeholder) selector = `[placeholder="${escapeCss(field.placeholder)}"]`;
      else if (field.ariaLabel) selector = `[aria-label="${escapeCss(field.ariaLabel)}"]`;

      if (!selector) continue;

      const element = frame.locator(selector).first();
      if (!(await element.isVisible({ timeout: 1000 }).catch(() => false))) continue;

      if (dec.action === "fill") {
        await element.fill(dec.value);
        fieldsFilled++;
        if (field.tagName === "textarea" || dec.value.length > 50) {
          questionsAnswered++;
          console.log(`✨ [Agent] Solved: "${field.label || field.placeholder || 'Custom Question'}" ➔ ${dec.value.slice(0, 70)}...`);
        } else {
          console.log(`📝 [Agent] Filled: ${field.label || field.name} ➔ ${dec.value}`);
        }
      } else if (dec.action === "upload") {
        await element.setInputFiles(tailoredResumePdfPath);
        resumeAttached = true;
        fieldsFilled++;
        console.log(`📎 [Agent] Attached Tailored Resume PDF: ${tailoredResumePdfPath}`);
      } else if (dec.action === "select") {
        await element.selectOption({ label: dec.value }).catch(async () => {
          await element.selectOption({ value: dec.value });
        });
        fieldsFilled++;
        console.log(`🔘 [Agent] Selected: ${field.label} ➔ ${dec.value}`);
      } else if (dec.action === "check") {
        await element.check();
        fieldsFilled++;
        console.log(`☑️ [Agent] Checked: ${field.label}`);
      }
    } catch (err) {
      console.warn(`Could not execute decision for field ${field.label || field.name}:`, err);
    }
  }

  return { fieldsFilled, questionsAnswered, resumeAttached };
}
