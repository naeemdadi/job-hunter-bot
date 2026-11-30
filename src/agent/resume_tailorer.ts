import * as fs from "node:fs/promises";
import * as path from "node:path";
import { exec } from "node:child_process";
import { promisify } from "node:util";
import { callAntigravityAgent } from "./antigravity_client.ts";
import { APPLICATIONS_DIR, TECTONIC_BIN, baseResumePdfPath, baseResumeTexPath } from "../paths.ts";

const execAsync = promisify(exec);

function sanitizeForLatex(text: string): string {
  if (!text) return "";
  return text
    .replace(/(?<!\\)&/g, "\\&")
    .replace(/(?<!\\)%/g, "\\%")
    .replace(/(?<!\\)\$/g, "\\$")
    .replace(/(?<!\\)#/g, "\\#")
    .replace(/(?<!\\)_/g, "\\_");
}

function sanitizeBulletForLatex(text: string): string {
  if (!text) return "";
  let s = text.trim();
  if (s.startsWith("- ")) s = s.slice(2);
  if (s.startsWith("* ")) s = s.slice(2);
  // Convert markdown bold to LaTeX \textbf{...}
  s = s.replace(/\*\*(.*?)\*\*/g, "\\textbf{$1}");
  return sanitizeForLatex(s);
}

export interface TailoredApplicationPackage {
  company: string;
  jobTitle: string;
  coverLetter: string;
  tailoredResumePdfPath: string;
  isCached?: boolean;
}

/**
 * Checks if a tailored resume already exists for this company
 */
export async function getExistingTailoredApplication(company: string): Promise<TailoredApplicationPackage | null> {
  const cleanCompany = company.replace(/[^a-zA-Z0-9]/g, "_");
  const targetDir = path.join(APPLICATIONS_DIR, cleanCompany);
  const pdfPath = path.join(targetDir, `Naeem_Resume_${cleanCompany}.pdf`);
  const deliverablesPath = path.join(targetDir, "deliverables.txt");

  try {
    const pdfStat = await fs.stat(pdfPath);
    if (pdfStat.size > 1000) {
      let coverLetter = "";
      try {
        const delivText = await fs.readFile(deliverablesPath, "utf-8");
        const match = delivText.match(/--- COVER NOTE ---\s*([\s\S]*?)\s*--- TAILORED RESUME/);
        if (match) coverLetter = match[1].trim();
      } catch (_) {}

      return {
        company,
        jobTitle: "Engineered Role",
        coverLetter,
        tailoredResumePdfPath: pdfPath,
        isCached: true,
      };
    }
  } catch (_) {}

  return null;
}

/**
 * Compiles a tailored LaTeX resume using Tectonic and generates an authentic, engineer-to-engineer cover note.
 * Skips regeneration if an existing valid PDF exists unless forceRegenerate is true.
 */
export async function generateTailoredApplication(
  company: string,
  jobTitle: string,
  jobDescription: string,
  matchingAtomsContext: string,
  forceRegenerate: boolean = false
): Promise<TailoredApplicationPackage> {
  const cleanCompany = company.replace(/[^a-zA-Z0-9]/g, "_");
  const targetDir = path.join(APPLICATIONS_DIR, cleanCompany);
  await fs.mkdir(targetDir, { recursive: true });

  // 1. Check if already generated
  if (!forceRegenerate) {
    const existing = await getExistingTailoredApplication(company);
    if (existing) {
      console.log(`⚡ Using existing cached tailored resume for ${company}: ${existing.tailoredResumePdfPath}`);
      return existing;
    }
  }

  // 2. Load Base LaTeX Resume
  const baseTex = await fs.readFile(baseResumeTexPath(), "utf-8");

  // 3. Ask Antigravity Agent to generate tailored tagline, targeted bullet adjustments, and cover note
  const systemPrompt = `
You are an expert Career Co-Pilot for a Senior Full Stack Engineer (Naeem Dadi).
Rules:
1. Zero Corporate / AI Fluff: Banned words: thrilled, passionate, excited, synergy, spearheaded, cutting-edge.
2. NO EM-DASHES OR LONG DASHES: NEVER use em-dashes (—) or en-dashes (–). Use standard commas, parentheses, or separate sentences instead.
3. Tone: Direct, casual-yet-professional, grounded senior engineer speaking to a founder or hiring manager.
4. Grounding: Cite real systems, real trade-offs, and metrics from the provided past project write-ups (KB atoms).
5. Output strictly valid JSON.
`;

  const userPrompt = `
Company: ${company}
Job Title: ${jobTitle}
Job Description:
${jobDescription.slice(0, 3000)}

Verified Past Work (KB Atoms):
${matchingAtomsContext}

Generate tailored resume customizations and cover letter.
Respond strictly in JSON:
{
  "tagline": "Tailored 1-line professional summary subtitle (e.g. Senior Full-Stack Engineer with 5+ years building scalable React, Node.js & distributed systems)",
  "coverLetter": "A crisp, high-impact 2-3 paragraph cover note opening immediately with a relevant technical system analog (no generic praise).",
  "heroPagesTopBullet": "A tailored LaTeX \\item highlighting the exact matching architecture (e.g. Cloudflare Workers edge migration, BullMQ queues, LLM pipelines) with exact numbers (225+ live sites, 2M+ reqs/mo, sub-millisecond P50). Make sure to escape LaTeX special characters if needed."
}
`;

  let coverLetter = `Hi team,\n\nI saw you're hiring for a ${jobTitle} at ${company}. Over the past 5+ years, I have focused on building resilient full-stack systems, distributed task queues, and AI-powered product pipelines in TypeScript, React/Next.js, Node.js, and Postgres.\n\nLooking forward to speaking about how I can help your team ship fast and scale reliably.`;
  let tailoredTagline = `Product-Focused Full Stack Engineer with 5+ years of experience building AI-powered SaaS`;
  let tailoredBullet = ``;

  try {
    const res = await callAntigravityAgent(systemPrompt, userPrompt);
    let cleaned = res.output.replace(/```json/gi, "").replace(/```/g, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) cleaned = match[0];
    const parsed = JSON.parse(cleaned);

    if (parsed.coverLetter) coverLetter = parsed.coverLetter;
    if (parsed.tagline) tailoredTagline = parsed.tagline;
    if (parsed.heroPagesTopBullet) tailoredBullet = parsed.heroPagesTopBullet;
  } catch (e) {
    console.warn("Could not generate AI tailored cover note:", e);
  }

  // 4. Sanitize and apply tailoring to LaTeX source
  const safeTagline = sanitizeForLatex(tailoredTagline);
  let tailoredTex = baseTex;

  // Replace tagline under name
  tailoredTex = tailoredTex.replace(
    /\\noindent\\textcolor\{MyPurple\}\{Product-Focused Full Stack Engineer with 5\+ years of experience building AI-powered SaaS\}\\par/,
    `\\noindent\\textcolor{MyPurple}{${safeTagline}}\\par`
  );

  // If a tailored top bullet was generated, inject/replace the first item of Hero Pages
  if (tailoredBullet && tailoredBullet.trim().length > 10) {
    let cleanBullet = tailoredBullet.trim();
    if (cleanBullet.startsWith("\\item")) cleanBullet = cleanBullet.slice(5).trim();
    cleanBullet = sanitizeBulletForLatex(cleanBullet);

    tailoredTex = tailoredTex.replace(
      /\\item Joined as an \\textbf\{early engineer\} on an AI-powered website publishing platform, working directly with the CTO across infrastructure, deployment, and core product features\./,
      `\\item ${cleanBullet}`
    );
  }

  // 5. Write tailored LaTeX file
  const targetTexPath = path.join(targetDir, `Naeem_Resume_${cleanCompany}.tex`);
  await fs.writeFile(targetTexPath, tailoredTex, "utf-8");

  // 6. Compile with Tectonic
  let compiledPdfPath = baseResumePdfPath();
  try {
    const tectonicCmd = `"${TECTONIC_BIN}" "${targetTexPath}" --outdir "${targetDir}"`;
    await execAsync(tectonicCmd);
    const generatedPdf = path.join(targetDir, `Naeem_Resume_${cleanCompany}.pdf`);
    if (await fs.stat(generatedPdf).then(() => true).catch(() => false)) {
      compiledPdfPath = generatedPdf;
      console.log(`✅ Compiled tailored PDF: ${compiledPdfPath}`);
    }
  } catch (err) {
    console.warn("Tectonic compilation warning:", err);
  }

  // 7. Save deliverables text
  const deliverablesPath = path.join(targetDir, "deliverables.txt");
  await fs.writeFile(
    deliverablesPath,
    `=== APPLICATION DELIVERABLES FOR ${company} (${jobTitle}) ===\n\n` +
      `--- TAGLINE ---\n${tailoredTagline}\n\n` +
      `--- COVER NOTE ---\n${coverLetter}\n\n` +
      `--- TAILORED RESUME PDF ---\n${compiledPdfPath}\n`,
    "utf-8"
  );

  return {
    company,
    jobTitle,
    coverLetter,
    tailoredResumePdfPath: compiledPdfPath,
    isCached: false,
  };
}
