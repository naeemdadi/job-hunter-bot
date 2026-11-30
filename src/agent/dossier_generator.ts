import { chromium, type Browser, type Page } from "playwright";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import process from "node:process";
import { jobDb } from "../database.ts";
import { researchCompanyIntel, type CompanyIntel } from "./company_researcher.ts";
import { callAntigravityAgent } from "./antigravity_client.ts";
import { extractFormFieldsFromPage, type ExtractedFormField } from "./form_agent.ts";
import type { CandidateProfile } from "../auto_apply/adapters/greenhouse.ts";
import {
  APPLICATIONS_DIR,
  CANDIDATE_PROFILE_PATH,
  baseResumePdfPath,
  baseResumeTexPath,
  kbDir,
} from "../paths.ts";

if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile();
  } catch (_) {}
}

const KB_PROJECTS = ["sage-n2", "herokit-builder", "insomanager", "amex-perks", "pawlyclinic", "vouchkart"];

export interface SolvedQuestion {
  question: string;
  fieldType: string;
  answer: string;
  sourceStory?: string;
}

export interface ApplicationDossier {
  jobId: number;
  company: string;
  jobTitle: string;
  applyLink: string;
  companyIntel: CompanyIntel;
  selectedAtoms: string[];
  coverLetter: string;
  solvedQuestions: SolvedQuestion[];
  standardFields: Record<string, string>;
  baseResumePath: string;
  dossierMarkdownPath: string;
  generatedAt: string;
  isCached?: boolean;
}

interface AtomMetadata {
  relPath: string;
  title: string;
  stack: string;
  domain: string;
  outcome: string;
  problemExcerpt: string;
}

async function loadCandidateProfile(): Promise<CandidateProfile> {
  const raw = await fs.readFile(CANDIDATE_PROFILE_PATH, "utf-8");
  return JSON.parse(raw);
}

function parseAtomMetadata(rawContent: string, relPath: string): AtomMetadata {
  const meta: AtomMetadata = {
    relPath,
    title: path.basename(relPath, ".md"),
    stack: "",
    domain: "",
    outcome: "",
    problemExcerpt: "",
  };

  const fmMatch = rawContent.match(/^---\s*([\s\S]*?)\s*---/);
  if (fmMatch) {
    const lines = fmMatch[1].split("\n");
    for (const line of lines) {
      const titleMatch = line.match(/^title:\s*(.+)$/i);
      if (titleMatch) meta.title = titleMatch[1].trim().replace(/^["']|["']$/g, "");
      const stackMatch = line.match(/^stack:\s*(.+)$/i);
      if (stackMatch) meta.stack = stackMatch[1].trim();
      const domainMatch = line.match(/^domain:\s*(.+)$/i);
      if (domainMatch) meta.domain = domainMatch[1].trim();
      const outcomeMatch = line.match(/^outcome:\s*(.+)$/i);
      if (outcomeMatch) meta.outcome = outcomeMatch[1].trim().replace(/^["']|["']$/g, "");
    }
  }

  const probMatch = rawContent.match(/##\s*Problem\s*([\s\S]*?)(?=##|$)/i);
  if (probMatch) {
    const probLines = probMatch[1].trim().split("\n").filter((l) => l.trim().length > 0);
    meta.problemExcerpt = probLines.slice(0, 2).join(" ");
  }

  return meta;
}

/**
 * Builds an index of all projects with their OVERVIEW.md and parsed atom metadata
 */
async function loadAllProjectOverviews(): Promise<{ catalogText: string; allAtoms: AtomMetadata[] }> {
  let catalog = "";
  const allAtoms: AtomMetadata[] = [];
  const kb = kbDir();

  for (const proj of KB_PROJECTS) {
    const projDir = path.join(kb, proj);
    try {
      let overview = "";
      try {
        overview = await fs.readFile(path.join(projDir, "OVERVIEW.md"), "utf-8");
      } catch (_) {}

      const files = await fs.readdir(projDir);
      const atomFiles = files.filter((f) => f.endsWith(".md") && f !== "OVERVIEW.md" && f !== "index.md").sort();

      catalog += `\n\n========================================\n`;
      catalog += `PROJECT: ${proj}\n`;
      catalog += `========================================\n`;
      catalog += `${overview.slice(0, 1000)}\n\n`;
      catalog += `VERIFIED ATOMIC WRITEUPS IN ${proj}:\n`;

      for (const atom of atomFiles) {
        const relPath = `${proj}/${atom}`;
        try {
          const content = await fs.readFile(path.join(projDir, atom), "utf-8");
          const meta = parseAtomMetadata(content, relPath);
          allAtoms.push(meta);

          catalog += `  - [${relPath}]\n`;
          catalog += `    Title: ${meta.title}\n`;
          if (meta.stack) catalog += `    Stack: ${meta.stack}\n`;
          if (meta.domain) catalog += `    Domain: ${meta.domain}\n`;
          if (meta.outcome) catalog += `    Outcome: ${meta.outcome}\n`;
          if (meta.problemExcerpt) catalog += `    Problem: ${meta.problemExcerpt.slice(0, 180)}...\n`;
        } catch (_) {
          catalog += `  - [${relPath}]\n`;
        }
      }
    } catch (_) {}
  }
  return { catalogText: catalog, allAtoms };
}

/**
 * Dynamically loads skill instructions and reference guides from local or global customizations
 */
async function loadSkillInstructions(skillName: string, subFiles: string[] = ["references/edit.md", "SKILL.md"]): Promise<string> {
  const searchRoots = [
    path.join(process.cwd(), ".agents/skills", skillName),
    ...(process.env.CONTRIBUTIONS_KB_DIR ? [path.join(kbDir(), ".agents/skills", skillName)] : []),
    path.join(process.env.HOME || "", ".gemini/config/skills", skillName),
  ];

  let combined = "";
  for (const root of searchRoots) {
    let found = false;
    for (const subFile of subFiles) {
      try {
        const filePath = path.join(root, subFile);
        const content = await fs.readFile(filePath, "utf-8");
        combined += `\n--- Skill Guide: ${skillName}/${subFile} ---\n${content}\n`;
        found = true;
      } catch (_) {}
    }
    if (found) break;
  }
  return combined.trim();
}

/**
 * Loads the complete text of the verified Base Resume (LaTeX source)
 */
async function loadBaseResumeContext(): Promise<string> {
  const resumeTexPath = baseResumeTexPath();
  try {
    return await fs.readFile(resumeTexPath, "utf-8");
  } catch (_) {
    return "";
  }
}

/**
 * Intelligent keyword/domain fallback if LLM selection fails
 */
function scoreFallbackAtoms(
  allAtoms: AtomMetadata[],
  targetText: string,
  count = 3
): string[] {
  const queryTerms = targetText.toLowerCase().split(/[^a-z0-9+#.-]+/).filter((t) => t.length > 2);
  
  const scored = allAtoms.map((atom) => {
    let score = 0;
    const atomCorpus = `${atom.relPath} ${atom.title} ${atom.stack} ${atom.domain} ${atom.outcome} ${atom.problemExcerpt}`.toLowerCase();
    for (const term of queryTerms) {
      if (atomCorpus.includes(term)) score += 1;
    }
    return { relPath: atom.relPath, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, count).map((s) => s.relPath);
}

/**
 * Step 1: Antigravity Agent selects the most relevant KB atoms based on full JD, Company Intel, and verified Resume
 */
async function selectRelevantKbAtoms(
  company: string,
  role: string,
  companyIntel: CompanyIntel,
  jobDescription: string,
  resumeContext: string
): Promise<string[]> {
  const { catalogText, allAtoms } = await loadAllProjectOverviews();

  const systemPrompt = `
You are an expert technical recruiter and senior engineering architect matching a candidate's verified Knowledge Base atoms to a specific company and role.

Your task is to review the candidate's verified background and select the 2 to 4 most technically relevant atomic writeups that genuinely mirror the company's core engineering problems.

CRITICAL SELECTION RULES:
1. Architectural Analog Match: Look at the actual engineering bottlenecks the company solves (e.g. AI pipeline resilience, LLM output validation/repair, async webhook ingestion, PostgreSQL schema/transaction modeling, API latency, Redis caching, real-time media/WebSockets).
2. NEVER Force-Fit Unrelated Domains:
   - Do NOT select static HTML edge caching (herokit-builder/02-cloudflare-edge-site-delivery.md) for real-time audio or live AI streaming unless edge routing / auth is explicitly required.
   - Do NOT select document OCR / PDF extraction (insomanager/01-multi-claim-ocr-extraction-pipeline.md) for live conversational AI unless document processing is explicitly required.
   - Do NOT select e-commerce search aggregation (amex-perks/01-opensearch-aggregation-migration.md) for real-time messaging, streaming, or unrelated stacks.
3. Select 2 to 4 atoms that provide the strongest authentic proof of the candidate's abilities.
4. Output strictly valid JSON with this exact schema:
{
  "selectedAtoms": [
    "project-name/atom-file.md",
    "project-name/atom-file.md"
  ],
  "reasoning": "Brief explanation of why these atoms directly map to the role's core engineering challenges."
}
`;

  const userPrompt = `
Target Company: ${company}
Target Role: ${role}
Core Product: ${companyIntel.coreProduct}
Tech Focus: ${companyIntel.techFocus.join(", ")}
Engineering Challenges: ${companyIntel.keyChallenges}

Full Job Description:
${jobDescription}

Candidate Project Catalog (With verified summaries, stacks, and outcomes):
${catalogText}

Select the 2 to 4 most relevant atoms. Respond strictly in JSON:
`;

  try {
    const res = await callAntigravityAgent(systemPrompt, userPrompt);
    let cleaned = res.output.replace(/```json/gi, "").replace(/```/g, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) cleaned = match[0];
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed.selectedAtoms) && parsed.selectedAtoms.length > 0) {
      // Validate that all selected atoms actually exist
      const validAtoms = parsed.selectedAtoms.filter((atomPath: string) =>
        allAtoms.some((a) => a.relPath === atomPath || atomPath.endsWith(path.basename(a.relPath)))
      );
      if (validAtoms.length > 0) {
        console.log(`🎯 [KB Selector] Selected ${validAtoms.length} target atoms:`, validAtoms);
        return validAtoms;
      }
    }
  } catch (err) {
    console.warn("Could not automatically select atoms via LLM, computing smart fallback:", err);
  }

  // Smart fallback using keyword and domain scoring
  const targetText = `${role} ${companyIntel.coreProduct} ${companyIntel.techFocus.join(" ")} ${companyIntel.keyChallenges} ${jobDescription}`;
  const fallbackAtoms = scoreFallbackAtoms(allAtoms, targetText, 3);
  console.log(`🎯 [KB Selector] Using smart-scored fallback atoms:`, fallbackAtoms);
  return fallbackAtoms;
}

/**
 * Step 2: Load the complete text of only the selected atoms
 */
async function loadSelectedAtomsContent(atomPaths: string[]): Promise<string> {
  const kb = kbDir();
  let fullText = "";
  for (const relPath of atomPaths) {
    try {
      const absPath = path.join(kb, relPath);
      const content = await fs.readFile(absPath, "utf-8");
      fullText += `\n\n========================================\n`;
      fullText += `VERIFIED ATOM: ${relPath}\n`;
      fullText += `========================================\n`;
      fullText += content;
    } catch (_) {
      console.warn(`Could not read atom file: ${relPath}`);
    }
  }
  return fullText;
}

/**
 * Deterministic application directory path based on company slug and job ID
 */
export function getDossierDir(company: string, jobId: number): string {
  const cleanCompany = company.toLowerCase().replace(/[^a-z0-9]/g, "_").replace(/_+/g, "_").slice(0, 30);
  return path.join(APPLICATIONS_DIR, `${cleanCompany}_${jobId}`);
}

/**
 * Inspects live form and extracts real application questions
 */
async function scrapeLiveFormQuestions(url: string): Promise<ExtractedFormField[]> {
  let browser: Browser | null = null;
  try {
    console.log(`🌐 [Live Inspector] Inspecting application form at ${url}...`);
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36",
    });

    const page: Page = await context.newPage();
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 25000 });
    await page.waitForTimeout(1500);

    const { fields } = await extractFormFieldsFromPage(page);
    return fields;
  } catch (err) {
    console.warn("Could not inspect live form via Playwright, falling back to heuristic questions:", err);
    return [];
  } finally {
    if (browser) await browser.close().catch(() => {});
  }
}

function cleanAiPunctuation(text: string): string {
  if (!text) return "";
  let cleaned = text
    .replace(/—/g, ", ") // Replace em-dashes with natural comma
    .replace(/–/g, "-") // Replace en-dashes with normal hyphen
    .replace(/\s*,\s*,/g, ", ") // Clean up any duplicate commas
    .replace(/[ \t]{2,}/g, " ") // Clean up extra spaces
    .replace(/,\s*\./g, ".")
    .replace(/Next\.\s*js/gi, "Next.js")
    .replace(/Node\.\s*js/gi, "Node.js")
    .replace(/React\.\s*js/gi, "React.js")
    .replace(/Vue\.\s*js/gi, "Vue.js")
    // Clarity surface residue cleanup (filter out empty AI filler and buzzwords)
    .replace(/\b(delve|delving|tapestry|beacon|groundbreaking|seamlessly|spearheaded|testament to)\b/gi, "")
    .replace(/\b(at its core|it is important to note|in conclusion|looking ahead)\b/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  // Safety net: anonymize any client/enterprise names that slipped through
  cleaned = cleaned
    .replace(/\bPawly\s*Clinic\b/gi, "a multi-region vet telehealth platform")
    .replace(/\bAppvocard\b/gi, "a legal document processing platform")
    .replace(/\bAmerican\s+Express\b/gi, "a global financial services enterprise")
    .replace(/\bAmex\b/gi, "a major financial services perks portal");

  // If the text was returned as a single block without double newlines, split it into readable paragraphs
  if (!cleaned.includes("\n\n") && cleaned.length > 300) {
    const sentences = cleaned.match(/[^.!?]+[.!?]+/g) || [cleaned];
    if (sentences.length >= 6) {
      const p1 = sentences.slice(0, 2).join(" ").trim();
      const p2 = sentences.slice(2, sentences.length - 2).join(" ").trim();
      const p3 = sentences.slice(sentences.length - 2).join(" ").trim();
      cleaned = `${p1}\n\n${p2}\n\n${p3}`;
    } else if (sentences.length >= 4) {
      const p1 = sentences.slice(0, 2).join(" ").trim();
      const p2 = sentences.slice(2).join(" ").trim();
      cleaned = `${p1}\n\n${p2}`;
    }
  }

  return cleaned;
}

/**
 * Generates or retrieves the complete bespoke application dossier
 */
export async function generateApplicationDossier(
  jobId: number,
  options: { forceRefresh?: boolean } = {}
): Promise<ApplicationDossier> {
  const job = jobDb.getJobById(jobId);
  if (!job) {
    throw new Error(`Job ID ${jobId} not found in database.`);
  }

  const targetDir = getDossierDir(job.company, jobId);
  const jsonPath = path.join(targetDir, "dossier.json");
  const mdPath = path.join(targetDir, "dossier.md");

  // 1. Check Cache
  if (!options.forceRefresh) {
    try {
      const existingRaw = await fs.readFile(jsonPath, "utf-8");
      const existing: ApplicationDossier = JSON.parse(existingRaw);
      existing.isCached = true;
      console.log(`⚡ [Dossier] Using cached application dossier for ${job.company} (Job #${jobId})`);
      return existing;
    } catch (_) {}
  }

  await fs.mkdir(targetDir, { recursive: true });

  const profile = await loadCandidateProfile();
  const baseResumePath = baseResumePdfPath();
  const resumeContext = await loadBaseResumeContext();

  // 2. Company Research
  console.log(`🔍 [1/4] Researching ${job.company} vision, leadership & architecture...`);
  const companyIntel = await researchCompanyIntel(job.company, job.snippetSummary || "");

  // 3. Intelligent KB Atom Selection (Stage 1)
  console.log(`🎯 [2/4] Selecting the most relevant Knowledge Base atoms for ${job.company}...`);
  const selectedAtoms = await selectRelevantKbAtoms(
    job.company,
    job.jobTitle,
    companyIntel,
    job.snippetSummary || "",
    resumeContext
  );
  const deepAtomsContent = await loadSelectedAtomsContent(selectedAtoms);

  // 4. Live Form Inspection
  console.log(`📋 [3/4] Extracting exact live questions from application portal...`);
  const rawFields = await scrapeLiveFormQuestions(job.applyLink || "");

  // Identify genuinely custom questions that need smart AI answers
  const candidateQuestions: { label: string; placeholder: string; type: string }[] = [];

  // Strict list of field patterns representing standard profile, demographic, file upload, or trivial dropdowns
  const ignoredFieldPatterns = [
    /\b(first[_\s-]?name|last[_\s-]?name|full[_\s-]?name|preferred[_\s-]?name)\b/i,
    /\b(email|phone|mobile|telephone|address|street|postal|zip|city|state|province|country|location)\b/i,
    /\b(resume|cv|file|attach|upload|drag and drop|document|cover[_\s-]?letter)\b/i,
    /\b(linkedin|github|portfolio|website|twitter|x\.com|social|url|link)\b/i,
    /\b(gender|pronoun|race|ethnicity|veteran|disability|demographic|survey|eeo|equal opportunity)\b/i,
    /\b(consent|agree|terms|privacy|policy|gdpr|acknowledge|certify|declare|collecting, storing)\b/i,
    /\b(stay up to date|alerts|newsletter|receive alerts|culture and careers|marketing communications)\b/i,
    /\b(have you ever worked|previously employed|relocate|relocation|notice period|start date|compensation|salary|expected|rate)\b/i,
    /\b(sponsorship|authorized to work|legal authorization|visa|require sponsorship|work authorization)\b/i,
    /\b(how did you hear|how did you learn|source|referred by|employee referral|if you answered|specify here)\b/i,
    /\b(years.*experience|experience.*years|total experience|years of exp|how many years|select)\b/i,
  ];

  for (const f of rawFields) {
    const label = (f.label || f.placeholder || f.name || "").trim();
    if (!label || label.length < 3) continue;

    // Skip dropdowns / selects / radios / checkboxes as essay questions
    if (f.tagName === "select" || f.type === "radio" || f.type === "checkbox") continue;

    // Check if it matches any ignored standard or trivial pattern
    const isIgnored = ignoredFieldPatterns.some(
      (pattern) => pattern.test(label) || pattern.test(f.name || "") || pattern.test(f.placeholder || "")
    );
    if (isIgnored) continue;

    // We only want genuine open-ended essay questions (textareas or explicit question prompts)
    const isQuestionPrompt =
      f.tagName === "textarea" ||
      /\?|why|tell us|describe|what interests you|challenging project|architecture you built|why do you want/i.test(label);

    if (isQuestionPrompt) {
      candidateQuestions.push({
        label: label,
        placeholder: f.placeholder,
        type: f.tagName === "textarea" ? "Long Text" : "Short Text",
      });
    }
  }

  // Deduplicate candidate questions
  const seenLabels = new Set<string>();
  const uniqueQuestions = candidateQuestions.filter((q) => {
    const key = q.label.toLowerCase().trim();
    if (seenLabels.has(key)) return false;
    seenLabels.add(key);
    return true;
  });

  const finalQuestions = uniqueQuestions;

  // 5. Antigravity Agent Question Solving & Cover Letter Synthesis (Stage 2)
  console.log(
    `🧠 [4/4] Generating bespoke cover note ${
      finalQuestions.length > 0 ? `& solving ${finalQuestions.length} live form questions` : "(no custom form questions needed)"
    } via Antigravity Agent...`
  );

  // Detect and resolve real company name if the scraped name was a slug
  let resolvedCompany = job.company;
  if (
    /^[a-z0-9]+-[a-z0-9-]+$/i.test(resolvedCompany) ||
    resolvedCompany.toLowerCase().includes("software-engineer") ||
    resolvedCompany.toLowerCase().includes("viewjob")
  ) {
    const atMatch = (job.jobTitle || "").match(/\b(?:at|@)\s+([A-Za-z0-9\s.,&'-]{2,35})(?:\s*\||\s*-|\s*\(|$)/i);
    if (atMatch && atMatch[1]) {
      resolvedCompany = atMatch[1].trim();
    }
  }

  // Load dynamic Clarity skill guidelines directly from disk
  const clarityGuide = await loadSkillInstructions("clarity", ["references/edit.md", "SKILL.md"]);

  const systemPrompt = `
You are an expert Job Hunter Co-Pilot and Senior Full Stack Engineer (Naeem Dadi).
Your task is to write an authentic, high-converting, engineer-to-engineer Application Dossier (cover letter and answers to screening questions).

STRICT NDA & ANONYMIZATION RULES (MANDATORY):
- NEVER mention the name "Sage" -> Anonymize as "an AI creator SaaS platform" or "a creator workflow platform".
- NEVER mention the name "Amex" or "American Express" -> Anonymize as "a major global financial services enterprise" or "a high-traffic corporate perks portal".
- NEVER mention the name "Pawlyclinic" -> Anonymize as "a multi-region vet telehealth platform".
- You MAY mention public/personal products: "HeroKit" (website builder platform), "VouchKart" (consumer trust & verification platform), "Insomanager" (insolvency case management platform).
- Never cite internal git statistics or commit counts (e.g. omit "1,001 commits", "92.7k lines churn"). Focus on architecture, tradeoffs, and product outcomes.

CORE FORMAT & HUMAN-VOICE RULES:
- STRICT ZERO EM-DASHES OR EN-DASHES: NEVER use em-dashes (—) or en-dashes (–). Use standard commas, parentheses, or separate sentences instead.
- 3-Paragraph Visual Layout:
  * Paragraph 1: Direct Hook & Problem Recognition (2-3 sentences acknowledging company's core bottleneck & tech stack match. Zero throat-clearing).
  * Paragraph 2: Deep Technical Proof (3-5 sentences citing 2 concrete systems from provided atoms with specific mechanisms, tradeoffs, and verified outcomes).
  * Paragraph 3: Ownership & Call to Discuss (1-2 sentences on autonomous backend ownership and peer-level architecture chat).
- Word Count: 180-230 words total. Punchy, scannable, separated by "\\n\\n".
- Output strictly valid JSON.

WRITING STANDARDS & STYLE GUIDELINES (Strictly follow this loaded Clarity Skill):
${clarityGuide || "Preserve truth and ownership. Focus on mechanism over magnitude. Cut corporate fluff and empty buzzwords."}
`;

  const userPrompt = `
Target Company: ${resolvedCompany}
Target Role: ${job.jobTitle}

Company Intelligence:
- Core Product: ${companyIntel.coreProduct}
- Tech Focus: ${companyIntel.techFocus.join(", ")}
- Leadership: ${companyIntel.foundersOrLeadership.join(", ") || "Founding Team"}
- Key Engineering Challenges: ${companyIntel.keyChallenges}

Full Job Description:
${job.snippetSummary || ""}

Candidate Selected Knowledge Base Atoms (Full Verified Text):
${deepAtomsContent}

${
  finalQuestions.length > 0
    ? `Live Form Questions to Answer (${finalQuestions.length} questions):\n${JSON.stringify(finalQuestions, null, 2)}`
    : `No custom essay questions required.`
}

Requirements:
1. "coverLetter": A punchy 3-paragraph engineer-to-engineer cover letter with "\\n\\n" between paragraphs. Grounded strictly in the selected atoms. Zero em-dashes (—). Anonymize Sage/Amex/Pawlyclinic.
${
  finalQuestions.length > 0
    ? `2. "solvedQuestions": Array of answers for each question:
   [
     {
       "question": "Exact question text",
       "fieldType": "Field type",
       "answer": "Grounded, concise engineer answer (80-140 words). For 'Why Company', focus on their actual engineering architecture/constraints and how your backend experience translates. For technical questions, follow: Context & Failure Mode -> Technical Tradeoff -> Outcome. Zero em-dashes (—). Anonymize NDA names.",
       "sourceStory": "relative/path/to/atom.md"
     }
   ]`
    : `2. "solvedQuestions": []`
}

Respond strictly in JSON format:
{
  "coverLetter": "...",
  "solvedQuestions": [...]
}
`;

  let coverLetter = `Hi team,\n\nI saw you're hiring for a ${job.jobTitle} at ${resolvedCompany}. Over the past 5+ years, I have built distributed backend systems, async queues, and AI-powered product workflows in TypeScript, Node.js, and PostgreSQL.\n\nLooking forward to speaking about how I can help your team ship fast and scale reliably.`;
  let solvedQuestions: SolvedQuestion[] = [];

  try {
    const res = await callAntigravityAgent(systemPrompt, userPrompt);
    let cleaned = res.output.replace(/```json/gi, "").replace(/```/g, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) cleaned = match[0];
    const parsed = JSON.parse(cleaned);

    if (parsed.coverLetter) coverLetter = cleanAiPunctuation(parsed.coverLetter);
    if (Array.isArray(parsed.solvedQuestions)) {
      solvedQuestions = parsed.solvedQuestions.map((sq: any) => ({
        ...sq,
        question: cleanAiPunctuation(sq.question || ""),
        answer: cleanAiPunctuation(sq.answer || ""),
      }));
    }
  } catch (err) {
    console.warn("Could not generate AI answers via Antigravity Agent:", err);
  }

  // 6. Standard Profile Fields for Easy 1-Click Copying
  const standardFields: Record<string, string> = {
    "Full Name": profile.personal.fullName,
    "Email": profile.personal.email,
    "Phone": profile.personal.phone,
    "Location": profile.personal.location,
    "LinkedIn": profile.links.linkedin,
    "GitHub": profile.links.github,
    "Portfolio / Website": profile.links.portfolio,
    "Twitter / X": profile.links.twitter || "https://x.com/naeem_dadi",
    "Desired Salary": profile.work.expectedSalaryUsd || "$100,000 - $130,000 USD / year",
    "Notice Period": "Immediate / 2 weeks",
    "Work Authorization": "Authorized in India / Remote Worldwide (Requires visa sponsorship for US/UK relocation)",
  };

  // 7. Build Human-Readable Markdown Dossier
  let mdContent = `# 🎯 Application Dossier: ${job.jobTitle} @ ${resolvedCompany}\n\n`;
  mdContent += `**Apply Link**: [${job.applyLink}](${job.applyLink})\n`;
  mdContent += `**Base Resume PDF**: \`${baseResumePath}\`\n`;
  mdContent += `**Generated**: ${new Date().toLocaleString()}\n\n`;
  mdContent += `---\n\n`;

  mdContent += `## 🏢 Company & Leadership Intelligence\n\n`;
  mdContent += `* **Core Product**: ${companyIntel.coreProduct}\n`;
  mdContent += `* **Tech Stack Focus**: ${companyIntel.techFocus.join(", ")}\n`;
  if (companyIntel.foundersOrLeadership.length > 0) {
    mdContent += `* **Founders / Leadership**: ${companyIntel.foundersOrLeadership.join(", ")}\n`;
  }
  mdContent += `* **Key Engineering Challenges**: ${companyIntel.keyChallenges}\n\n`;
  mdContent += `---\n\n`;

  mdContent += `## ✉️ Targeted Engineer-to-Engineer Cover Note\n\n`;
  mdContent += `\`\`\`text\n${coverLetter}\n\`\`\`\n\n`;
  mdContent += `---\n\n`;

  mdContent += `## ❓ Live Application Questions & Answers\n\n`;
  if (solvedQuestions.length > 0) {
    solvedQuestions.forEach((sq, idx) => {
      mdContent += `### Q${idx + 1}: ${sq.question}\n`;
      if (sq.sourceStory) mdContent += `*Source Story: ${sq.sourceStory}*\n\n`;
      mdContent += `\`\`\`text\n${sq.answer}\n\`\`\`\n\n`;
    });
  } else {
    mdContent += `*No custom screening questions detected on page.*\n\n`;
  }

  mdContent += `---\n\n`;
  mdContent += `## 📋 Quick Copy Profile Fields\n\n`;
  for (const [key, val] of Object.entries(standardFields)) {
    mdContent += `* **${key}**: \`${val}\`\n`;
  }

  const dossier: ApplicationDossier = {
    jobId,
    company: resolvedCompany,
    jobTitle: job.jobTitle,
    applyLink: job.applyLink || "",
    companyIntel,
    selectedAtoms,
    coverLetter,
    solvedQuestions,
    standardFields,
    baseResumePath,
    dossierMarkdownPath: mdPath,
    generatedAt: new Date().toISOString(),
    isCached: false,
  };

  // 8. Save Files
  await fs.writeFile(jsonPath, JSON.stringify(dossier, null, 2), "utf-8");
  await fs.writeFile(mdPath, mdContent, "utf-8");

  console.log(`\n==================================================`);
  console.log(`✅ Application Dossier Ready for ${resolvedCompany}!`);
  console.log(`📁 Saved to: ${targetDir}`);
  console.log(`📄 Markdown: ${mdPath}`);
  console.log(`==================================================\n`);

  return dossier;
}
