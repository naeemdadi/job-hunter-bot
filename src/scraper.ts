import { GeminiEvaluator, GeminiDailyQuotaExhaustedError } from "./gemini_client.ts";
import { evaluateHardGate } from "./hard_gate_filter.ts";
import { fetchFullJobDescription } from "./job_page_fetcher.ts";
import { jobDb, type JobRecord } from "./database.ts";
import { CANDIDATE_SUMMARY_PATH } from "./paths.ts";
import {
  TARGET_ATS_COMPANIES,
  JSEARCH_QUERIES,
  FIRECRAWL_QUERIES,
  calculateFreshness,
} from "./config.ts";
import * as fs from "node:fs/promises";
import process from "node:process";

export interface RunJobSyncOptions {
  skipGpt?: boolean;
  gptBatchLimit?: number;
  evalOnly?: boolean;
}

// Helper to read candidate summary across environments
export async function getCandidateSummary(): Promise<string> {
  // CI has no local file (it's gitignored), so the summary comes in as a secret.
  if (process.env.CANDIDATE_SUMMARY) return process.env.CANDIDATE_SUMMARY;
  try {
    return await fs.readFile(CANDIDATE_SUMMARY_PATH, "utf-8");
  } catch (err) {
    console.warn("Could not read candidate_summary.md, returning empty string.", err);
    return "";
  }
}

/**
 * Normalizes a job URL to prevent duplicates caused by tracking parameters.
 * Strips common UTM tags, referrer tags, trailing slashes, and hash fragments.
 */
function normalizeJobUrl(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = "";

    const host = parsed.hostname.toLowerCase();
    const strictPathDomains = [
      "boards.greenhouse.io",
      "jobs.lever.co",
      "jobs.ashbyhq.com",
      "remotive.com",
    ];

    if (strictPathDomains.some((d) => host.includes(d))) {
      parsed.search = "";
    } else {
      const spamParams = [
        "utm_source",
        "utm_medium",
        "utm_campaign",
        "utm_term",
        "utm_content",
        "ref",
        "source",
        "gh_src",
        "lever-source",
        "gclid",
        "_gl",
        "refId",
      ];
      for (const p of spamParams) {
        parsed.searchParams.delete(p);
      }
    }

    let clean = parsed.toString();
    if (clean.endsWith("/")) {
      clean = clean.slice(0, -1);
    }
    return clean;
  } catch (_) {
    return rawUrl.trim();
  }
}

const EMAIL_REGEX = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const LINKEDIN_PROFILE_REGEX =
  /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/([a-zA-Z0-9_-]+)/g;

/**
 * Filters out non-engineering roles (Sales, HR, Marketing, Finance, Legal, etc.)
 * before inserting into database to prevent enterprise non-tech bloat.
 */
export function isRelevantEngineeringTitle(title: string): boolean {
  if (!title) return false;
  const lower = title.toLowerCase().trim();

  // 1. Filter out social media / forum / article discussion artifacts
  if (
    /'s post\b/i.test(lower) ||
    /\b(elixirforum|forum|discussion|reddit|hacker news|blog|curated jobs|top remote llm jobs)\b/i.test(lower) ||
    /работа в\b/i.test(lower) ||
    /^\s*jobs list\b/i.test(lower)
  ) {
    return false;
  }

  // 2. Comprehensive Non-Tech Exclusions (Operations, Sales, HR, Legal, Marketing, Finance, Support, Design, PM)
  const nonTechExclusions = [
    /\b(sales|account executive|sdr|bdr|sales development|account manager|account representative|adr|business development|gtm strategy|partner programs|isv partnerships)\b/i,
    /\b(recruiter|recruiting|talent acquisition|sourcer|people ops|human resources|hr |employee experience|workplace|facilities|office coordinator|executive assistant|travel manager|benefits|mobility specialist|lifecycle specialist)\b/i,
    /\b(marketing|seo|copywriter|content manager|growth marketer|social media|events specialist|community manager|product content|brand designer|video editor)\b/i,
    /\b(legal|counsel|lawyer|disputes lawyer|paralegal|compliance officer|contract manager|privacy officer|tax analyst|direct tax|edd analyst|fraud analyst)\b/i,
    /\b(finance|accountant|accounting|payroll|tax manager|financial analyst|controller|fp&a|auditor)\b/i,
    /\b(customer support|customer success|customer advocate|tier 1|technical support rep|escalation management|tse i\b|tse ii\b|associate tse|technical services engineer)\b/i,
    /\b(product manager|group product manager|technical product manager|tpm|program manager|solution train manager|scrum master|agile coach)\b/i,
    /\b(product designer|ux designer|ui\/ux|graphic designer|creative director|design specialist|diagram creator)\b/i,
    /\b(security guard|data center technician|hardware technician|inventory|warehouse)\b/i,
    // Engineering Management (Target is IC Senior Engineer / Builder, not People Management)
    /\b(engineering manager|manager,?\s*(?:software|engineering|site reliability|sre|platform|infrastructure|devops|data|cloud)|director(?: of)? (?:software|engineering)|vp(?: of)? (?:software|engineering)|head of (?:software|engineering))\b/i,
    // Proprietary Enterprise Stacks (Candidate is modern TypeScript / Node / Full Stack)
    /\b(salesforce|salesforce cpq|servicenow|workday developer|sap developer|abap|netsuite|business systems|gtm tech)\b/i,
    // Pre-Sales, Consulting & Solutions Architecture
    /\b(solutions architect|partner (?:solutions )?architect|consulting engineer|customer architect|advisory (?:solutions )?architect|pre-sales|presales)\b/i,
    // Dedicated Security / Infosec (AppSec / SecOps / PenTesting)
    /\b(security (?:software )?engineer|product security|appsec|application security|information security|infosec|cyber\s*security|penetration tester|soc analyst)\b/i,
    // Developer Relations & Advocacy
    /\b(developer advocate|developer relations|devrel|technical evangelist)\b/i,
    // Non-Target Legacy / Hardware / Mobile / Web3 / QA Specializations
    /\b(java developer|java engineer|java backend|spring boot|j2ee|c\+\+|cuda|embedded|firmware|microcontroller|rtos|cad\/cam|\.net developer|\.net engineer|c# developer|c# engineer|asp\.net|cobol|mainframe|solidity|blockchain developer|ios developer|android developer|flutter developer|swift developer|loadrunner|jmeter|qa automation|sdet|test automation)\b/i,
  ];

  if (nonTechExclusions.some((p) => p.test(lower))) {
    return false;
  }

  // 3. Positive Requirement: Must contain genuine engineering / developer / technical keywords
  const techKeywords = [
    /\b(software|engineer|developer|full[-\s]?stack|frontend|front[-\s]?end|backend|back[-\s]?end)\b/i,
    /\b(product engineer|founding engineer|platform engineer|systems engineer|web developer|ui engineer)\b/i,
    /\b(forward deployed|devops|cloud engineer|site reliability|sre|infrastructure engineer|qa engineer)\b/i,
    /\b(architect|tech lead|technical lead|engineering lead|mts|member of (?:the )?technical staff)\b/i,
    /\b(sde|sde[-\s]*[123]|sde[-\s]*i{1,3}|software dev)\b/i,
    /\b(typescript|javascript|react|node|next\.js|python|golang|rust|graphql)\b/i,
    /\b(ai engineer|ml engineer|machine learning engineer|data engineer|analytics engineer)\b/i,
  ];

  return techKeywords.some((p) => p.test(lower));
}

/**
 * Intelligently extracts the hiring company name from page titles and URLs
 */
function extractRealCompanyName(title: string, snippet: string, url: string): string {
  // 1. Try Title patterns: "Software Engineer at Stripe", "Full Stack Engineer - Linear"
  const atMatch = title.match(/\b(?:at|@)\s+([A-Za-z0-9\s.,&'-]{2,35})(?:\s*\||\s*-|\s*\(|$)/i);
  if (atMatch && atMatch[1]) {
    const clean = atMatch[1].trim();
    if (!/^(linkedin|indeed|glassdoor|naukri|instahyre|wellfound|remote|jobs|apply|hiring)$/i.test(clean)) {
      return clean;
    }
  }

  const dashMatch = title.match(/-\s*([A-Za-z0-9\s.,&'-]{2,35})(?:\s*\||\s*\(|$)/);
  if (dashMatch && dashMatch[1]) {
    const clean = dashMatch[1].trim();
    if (!/^(linkedin|indeed|glassdoor|naukri|instahyre|wellfound|remote|jobs|apply|hiring)$/i.test(clean)) {
      return clean;
    }
  }

  // 2. Try URL domain parsing (e.g. jobs.ashbyhq.com/company-name -> Company-name)
  try {
    const parsedUrl = new URL(url);
    const host = parsedUrl.hostname.toLowerCase();
    if (host.includes("ashbyhq.com") || host.includes("greenhouse.io") || host.includes("lever.co")) {
      const seg = parsedUrl.pathname.split("/").filter(Boolean);
      if (seg.length > 0 && !/^(jobs|postings|viewjob|posts|job)$/i.test(seg[0])) {
        return seg[0].charAt(0).toUpperCase() + seg[0].slice(1);
      }
    }
    const domainParts = host.replace("www.", "").split(".");
    if (domainParts.length >= 2 && !/^(linkedin|indeed|glassdoor|naukri|instahyre|wellfound|google|remotive)$/i.test(domainParts[0])) {
      return domainParts[0].charAt(0).toUpperCase() + domainParts[0].slice(1);
    }
  } catch (_) {}

  return "Tech Startup";
}

function cleanHtmlToText(html: string): string {
  if (!html) return "";
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Tier 1: Greenhouse REST API
 */
async function fetchGreenhouseJobs(
  companyName: string,
  slug: string
): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const url = `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
    const res = await fetch(url);
    if (!res.ok) return jobs;

    const data = await res.json();
    const rawJobs = data.jobs || [];

    for (const j of rawJobs) {
      const title = j.title || "";
      if (!isRelevantEngineeringTitle(title)) continue;

      const locName = j.location?.name || "Remote";
      const applyUrl = normalizeJobUrl(j.absolute_url || "");
      const cleanDesc = cleanHtmlToText(j.content || "");
      const freshness = calculateFreshness(j.updated_at);

      if (!applyUrl) continue;

      let workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified" = "Unspecified";
      if (/remote/i.test(locName) || /remote/i.test(title)) workMode = "Remote";
      else if (/hybrid/i.test(locName)) workMode = "Hybrid";

      jobs.push({
        jobTitle: title,
        company: companyName,
        location: locName,
        workMode: workMode,
        applyLink: applyUrl,
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Greenhouse",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanDesc,
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn(`Greenhouse fetch failed for ${companyName}:`, err);
  }
  return jobs;
}

/**
 * Tier 1: Lever REST API
 */
async function fetchLeverJobs(
  companyName: string,
  slug: string
): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const url = `https://api.lever.co/v0/postings/${slug}?mode=json`;
    const res = await fetch(url);
    if (!res.ok) return jobs;

    const rawJobs = await res.json();
    if (!Array.isArray(rawJobs)) return jobs;

    for (const j of rawJobs) {
      const title = j.text || "";
      if (!isRelevantEngineeringTitle(title)) continue;

      const locName = j.categories?.location || "Remote";
      const commitment = j.categories?.commitment || "";
      const applyUrl = normalizeJobUrl(j.hostedUrl || j.applyUrl || "");

      let fullDesc = (j.descriptionPlain || "") + "\n\n" + (j.additionalPlain || "");
      if (!fullDesc.trim() && j.description) {
        fullDesc = cleanHtmlToText(j.description);
      }

      const freshness = calculateFreshness(j.createdAt);
      if (!applyUrl) continue;

      let workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified" = "Unspecified";
      if (
        j.workplaceType === "remote" ||
        /remote/i.test(locName) ||
        /remote/i.test(title) ||
        /remote/i.test(commitment)
      ) {
        workMode = "Remote";
      } else if (j.workplaceType === "hybrid" || /hybrid/i.test(locName)) {
        workMode = "Hybrid";
      }

      jobs.push({
        jobTitle: title,
        company: companyName,
        location: locName,
        workMode: workMode,
        applyLink: applyUrl,
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Lever",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: fullDesc.trim(),
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn(`Lever fetch failed for ${companyName}:`, err);
  }
  return jobs;
}

/**
 * Tier 1: Ashby REST API
 */
async function fetchAshbyJobs(
  companyName: string,
  slug: string
): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const url = `https://api.ashbyhq.com/posting-api/job-board/${slug}`;
    const res = await fetch(url);
    if (!res.ok) return jobs;

    const data = await res.json();
    const rawJobs = data.jobs || [];

    for (const j of rawJobs) {
      const title = j.title || "";
      if (!isRelevantEngineeringTitle(title)) continue;

      const locName = j.location || "Remote";
      const applyUrl = normalizeJobUrl(j.jobUrl || `https://jobs.ashbyhq.com/${slug}/${j.id}`);
      const cleanDesc = cleanHtmlToText(j.descriptionHtml || j.descriptionPlain || "");
      const freshness = calculateFreshness(j.publishedAt);

      if (!applyUrl) continue;

      let workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified" = "Unspecified";
      if (j.isRemote || /remote/i.test(locName) || /remote/i.test(title)) {
        workMode = "Remote";
      } else if (/hybrid/i.test(locName)) {
        workMode = "Hybrid";
      }

      jobs.push({
        jobTitle: title,
        company: companyName,
        location: locName,
        workMode: workMode,
        applyLink: applyUrl,
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Ashby",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanDesc,
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn(`Ashby fetch failed for ${companyName}:`, err);
  }
  return jobs;
}

/**
 * Tier 2: RemoteOK Open Job Feed (Public API)
 */
async function fetchRemoteOKJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const res = await fetch("https://remoteok.com/api?tag=dev", {
      headers: { "User-Agent": "JobHunterBot/1.0" },
    });
    if (!res.ok) return jobs;
    const rawJobs = await res.json();
    if (!Array.isArray(rawJobs)) return jobs;

    for (const j of rawJobs) {
      if (!j.position || !j.url) continue;
      if (!isRelevantEngineeringTitle(j.position)) continue;

      const freshness = calculateFreshness(j.date);
      jobs.push({
        jobTitle: j.position,
        company: j.company || "Tech Startup",
        location: j.location || "Remote Worldwide",
        workMode: "Remote",
        applyLink: normalizeJobUrl(j.url),
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "RemoteOK",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanHtmlToText(j.description || ""),
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn("RemoteOK fetch failed:", err);
  }
  return jobs;
}

/**
 * Tier 2: Jobicy Remote Software Feed (Public API)
 */
async function fetchJobicyJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const res = await fetch("https://jobicy.com/api/v2/remote-jobs?count=50&industry=engineering");
    if (!res.ok) return jobs;
    const data = await res.json();
    const rawJobs = data.jobs || [];

    for (const j of rawJobs) {
      if (!j.jobTitle || !j.url) continue;
      if (!isRelevantEngineeringTitle(j.jobTitle)) continue;

      const freshness = calculateFreshness(j.pubDate);
      jobs.push({
        jobTitle: j.jobTitle,
        company: j.companyName || "Tech Company",
        location: j.jobGeo || "Worldwide",
        workMode: "Remote",
        applyLink: normalizeJobUrl(j.url),
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Jobicy",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanHtmlToText(j.jobDescription || ""),
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn("Jobicy fetch failed:", err);
  }
  return jobs;
}

/**
 * Tier 2: Himalayas Remote API (Public API)
 */
async function fetchHimalayasJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const res = await fetch("https://himalayas.app/jobs/api?limit=50");
    if (!res.ok) return jobs;
    const data = await res.json();
    const rawJobs = data.jobs || [];

    for (const j of rawJobs) {
      const title = j.title || "";
      if (!isRelevantEngineeringTitle(title)) continue;

      const locRestrictions = Array.isArray(j.locationRestrictions) ? j.locationRestrictions.join(", ") : "";
      const locName = locRestrictions || "Remote Worldwide";
      const applyUrl = normalizeJobUrl(j.applicationLink || `https://himalayas.app/companies/${j.companySlug}/jobs/${j.slug}`);
      const cleanDesc = cleanHtmlToText(j.description || "");
      const freshness = calculateFreshness(j.pubDate);

      if (!applyUrl) continue;

      jobs.push({
        jobTitle: title,
        company: j.companyName || "Tech Startup",
        location: locName,
        workMode: "Remote",
        applyLink: applyUrl,
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Himalayas",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanDesc,
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn("Himalayas fetch failed:", err);
  }
  return jobs;
}

/**
 * Tier 2: We Work Remotely Open RSS Feeds (Public RSS)
 */
async function fetchWeWorkRemotelyJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  const feedUrls = [
    "https://weworkremotely.com/categories/remote-full-stack-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-back-end-programming-jobs.rss",
    "https://weworkremotely.com/categories/remote-front-end-programming-jobs.rss",
  ];

  for (const feed of feedUrls) {
    try {
      const res = await fetch(feed);
      if (!res.ok) continue;
      const xml = await res.text();

      const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
      let match;
      while ((match = itemRegex.exec(xml)) !== null) {
        const itemContent = match[1];
        const titleMatch =
          itemContent.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/i) ||
          itemContent.match(/<title>(.*?)<\/title>/i);
        const linkMatch = itemContent.match(/<link>(.*?)<\/link>/i);
        const descMatch =
          itemContent.match(/<description><!\[CDATA\[([\s\S]*?)\]\]><\/description>/i) ||
          itemContent.match(/<description>([\s\S]*?)<\/description>/i);
        const pubDateMatch = itemContent.match(/<pubDate>(.*?)<\/pubDate>/i);

        if (!titleMatch || !linkMatch) continue;

        const rawTitle = titleMatch[1] || "";
        let company = "Tech Startup";
        let title = rawTitle;
        if (rawTitle.includes(":")) {
          const parts = rawTitle.split(":");
          company = parts[0].trim();
          title = parts.slice(1).join(":").trim();
        }

        if (!isRelevantEngineeringTitle(title) && !isRelevantEngineeringTitle(rawTitle)) continue;

        const applyUrl = normalizeJobUrl(linkMatch[1].trim());
        if (!applyUrl) continue;

        const cleanDesc = cleanHtmlToText(descMatch ? descMatch[1] : "");
        const freshness = calculateFreshness(pubDateMatch ? pubDateMatch[1] : undefined);

        jobs.push({
          jobTitle: title,
          company: company,
          location: "Remote Worldwide",
          workMode: "Remote",
          applyLink: applyUrl,
          recruiterEmail: "",
          recruiterLinkedIn: "",
          sourcePortal: "WeWorkRemotely",
          dateScraped: new Date().toISOString().split("T")[0],
          snippetSummary: cleanDesc,
          gptStatus: "Pending",
          postedAt: freshness.postedAt,
          ageHours: freshness.ageHours,
          freshnessScore: freshness.freshnessScore,
        });
      }
    } catch (err) {
      console.warn(`WWR fetch failed for feed ${feed}:`, err);
    }
  }
  return jobs;
}

/**
 * Tier 2: Hacker News "Who is Hiring?" Monthly Thread
 * Direct access via HN Algolia search API for the latest active monthly thread.
 */
async function fetchHnHiringJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const threadRes = await fetch(
      "https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=Who%20is%20hiring&hitsPerPage=1"
    );
    if (!threadRes.ok) return jobs;
    const threadData = await threadRes.json();
    const story = threadData.hits?.find((h: any) => h.title?.includes("Who is hiring?"));
    if (!story) return jobs;

    const commentsRes = await fetch(
      `https://hn.algolia.com/api/v1/search?tags=comment,story_${story.objectID}&hitsPerPage=100`
    );
    if (!commentsRes.ok) return jobs;
    const commentsData = await commentsRes.json();

    for (const c of commentsData.hits || []) {
      const rawHtml = c.comment_text || "";
      if (!rawHtml || rawHtml.length < 50) continue;

      const text = rawHtml
        .replace(/<p>/gi, "\n\n")
        .replace(/<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "$1")
        .replace(/<[^>]+>/g, " ")
        .replace(/&#x2F;/g, "/")
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#x27;/g, "'")
        .trim();

      const firstLine = text.split("\n")[0] || "";
      const parts = firstLine.split("|").map((p) => p.trim());

      let company = "HN Hiring Startup";
      let role = firstLine;
      let location = "Remote / Unspecified";

      if (parts.length >= 2) {
        company = parts[0];
        role = parts[1];
        location = parts[2] || "Remote / Unspecified";
      }

      if (!isRelevantEngineeringTitle(role) && !isRelevantEngineeringTitle(firstLine)) continue;

      const emails = [...text.matchAll(EMAIL_REGEX)].map((m) => m[0]);
      const links = [...text.matchAll(/https?:\/\/[^\s<">]+/g)].map((m) => m[0]);
      const applyUrl = links[0] || `https://news.ycombinator.com/item?id=${c.objectID}`;
      const freshness = calculateFreshness(c.created_at);

      jobs.push({
        jobTitle: role.slice(0, 100),
        company: company.slice(0, 60),
        location: location.slice(0, 100),
        workMode: /remote/i.test(location) || /remote/i.test(firstLine) ? "Remote" : "Unspecified",
        applyLink: applyUrl,
        recruiterEmail: emails[0] || "",
        recruiterLinkedIn: "",
        sourcePortal: "HackerNews WhoIsHiring",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: text,
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn("Hacker News Who is Hiring fetch failed:", err);
  }
  return jobs;
}

/**
 * Tier 2: Remotive Open Job Feed
 */
async function fetchRemotiveJobs(): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  try {
    const url = "https://remotive.com/api/remote-jobs?category=software-dev&limit=50";
    const res = await fetch(url);
    if (!res.ok) return jobs;

    const data = await res.json();
    const rawJobs = data.jobs || [];

    for (const j of rawJobs) {
      const title = j.title || "";
      if (!isRelevantEngineeringTitle(title)) continue;

      const company = j.company_name || "";
      const locName = j.candidate_required_location || "Worldwide";
      const applyUrl = normalizeJobUrl(j.url || "");
      const cleanDesc = cleanHtmlToText(j.description || "");
      const freshness = calculateFreshness(j.publication_date);

      if (!applyUrl) continue;

      jobs.push({
        jobTitle: title,
        company: company,
        location: locName,
        workMode: "Remote",
        applyLink: applyUrl,
        recruiterEmail: "",
        recruiterLinkedIn: "",
        sourcePortal: "Remotive",
        dateScraped: new Date().toISOString().split("T")[0],
        snippetSummary: cleanDesc,
        gptStatus: "Pending",
        postedAt: freshness.postedAt,
        ageHours: freshness.ageHours,
        freshnessScore: freshness.freshnessScore,
      });
    }
  } catch (err) {
    console.warn("Remotive fetch failed:", err);
  }
  return jobs;
}

/**
 * Tier 2: JSearch RapidAPI
 */
async function fetchJSearchJobs(apiKey: string): Promise<JobRecord[]> {
  const jobs: JobRecord[] = [];
  if (!apiKey) return jobs;

  for (const q of JSEARCH_QUERIES) {
    try {
      // Fetch up to 5 pages (50 results) across active postings from the past week
      const url = `https://jsearch.p.rapidapi.com/search?query=${encodeURIComponent(
        q
      )}&page=1&num_pages=5&date_posted=week`;
      const res = await fetch(url, {
        headers: {
          "X-RapidAPI-Key": apiKey,
          "X-RapidAPI-Host": "jsearch.p.rapidapi.com",
        },
      });

      if (!res.ok) continue;
      const data = await res.json();
      const items = data.data || [];

      for (const item of items) {
        const title = item.job_title || "";
        if (!isRelevantEngineeringTitle(title)) continue;

        const company = item.employer_name || "";
        const locParts = [item.job_city, item.job_state, item.job_country].filter(Boolean);
        const locName = item.job_is_remote ? "Remote" : locParts.join(", ") || "India";
        const applyUrl = normalizeJobUrl(item.job_apply_link || item.job_google_link || "");
        const snippet = (item.job_description || "").trim();

        if (!applyUrl) continue;

        let workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified" = "Unspecified";
        if (item.job_is_remote || /remote/i.test(locName)) workMode = "Remote";

        const freshness = calculateFreshness(
          item.job_posted_at_datetime_utc || item.job_posted_at_timestamp
        );

        let sourcePortal = item.job_publisher || "Google Jobs";
        const urlLower = applyUrl.toLowerCase();
        if (urlLower.includes("linkedin.com") || /linkedin/i.test(sourcePortal)) sourcePortal = "LinkedIn";
        else if (urlLower.includes("naukri.com") || /naukri/i.test(sourcePortal)) sourcePortal = "Naukri";
        else if (urlLower.includes("indeed.com") || /indeed/i.test(sourcePortal)) sourcePortal = "Indeed";
        else if (urlLower.includes("instahyre.com") || /instahyre/i.test(sourcePortal)) sourcePortal = "Instahyre";
        else if (urlLower.includes("glassdoor.com") || /glassdoor/i.test(sourcePortal)) sourcePortal = "Glassdoor";
        else if (urlLower.includes("foundit.in") || /foundit/i.test(sourcePortal)) sourcePortal = "Foundit";
        else if (urlLower.includes("wellfound.com") || /wellfound/i.test(sourcePortal)) sourcePortal = "Wellfound";

        jobs.push({
          jobTitle: title,
          company: company,
          location: locName,
          workMode: workMode,
          applyLink: applyUrl,
          recruiterEmail: "",
          recruiterLinkedIn: "",
          sourcePortal: sourcePortal,
          dateScraped: new Date().toISOString().split("T")[0],
          snippetSummary: snippet,
          gptStatus: "Pending",
          postedAt: freshness.postedAt,
          ageHours: freshness.ageHours,
          freshnessScore: freshness.freshnessScore,
        });
      }
    } catch (err) {
      console.warn(`JSearch query error for "${q}":`, err);
    }
  }

  return jobs;
}

export async function runJobSync(options: RunJobSyncOptions = {}): Promise<{
  success: boolean;
  insertedCount: number;
  totalFound: number;
  evaluatedCount: number;
}> {
  const firecrawlApiKey = process.env.FIRECRAWL_API_KEY || "";
  const todayStr = new Date().toISOString().split("T")[0];

  let insertedCount = 0;
  let totalFound = 0;

  if (!options.evalOnly) {
    // 1. Cross-run deduplication using SQLite Database ($0.00 instant check)
    console.log("Loading existing job history from SQLite (data/jobs.sqlite)...");
    const seenUrls = jobDb.getAllApplyLinks();
    console.log(`Found ${seenUrls.size} existing job links in local SQLite. New listings will be deduplicated against this set.`);

    const recordsToInsert: JobRecord[] = [];

    function createProcessedJobRecord(job: JobRecord): JobRecord {
      const gateResult = evaluateHardGate({
        jobTitle: job.jobTitle,
        company: job.company,
        location: job.location,
        workMode: job.workMode,
        applyLink: job.applyLink,
        sourcePortal: job.sourcePortal,
        dateScraped: job.dateScraped,
        snippetSummary: job.snippetSummary,
      });

      if (!gateResult.passed) {
        return {
          ...job,
          decision: "SKIP",
          preFilterBucket: gateResult.bucket,
          priorityTier: "LOW PRIORITY",
          overallScore: 0,
          locationEligibility: gateResult.locationEligibility,
          gptStatus: "Skipped",
          recommendedAction: `SKIP: ${gateResult.reason}`,
          prosCons: `🔴 **HARD GATE REJECT (Pre-GPT Filter)**: ${gateResult.reason}\n*Matched rule*: \`${gateResult.matchedRule}\``,
        };
      }

      return {
        ...job,
        preFilterBucket: gateResult.bucket,
        locationEligibility: gateResult.locationEligibility,
        gptStatus: "Pending",
      };
    }

  for (const c of TARGET_ATS_COMPANIES) {
    let atsJobs: JobRecord[] = [];
    if (c.platform === "greenhouse") {
      atsJobs = await fetchGreenhouseJobs(c.name, c.slug);
    } else if (c.platform === "lever") {
      atsJobs = await fetchLeverJobs(c.name, c.slug);
    } else if (c.platform === "ashby") {
      atsJobs = await fetchAshbyJobs(c.name, c.slug);
    }

    for (const job of atsJobs) {
      if (!seenUrls.has(job.applyLink)) {
        seenUrls.add(job.applyLink);
        recordsToInsert.push(createProcessedJobRecord(job));
      }
    }
  }
  console.log(`Tier 1 complete. Found fresh jobs from direct ATS APIs.`);

  // =========================================================================
  // TIER 2: Direct Open Startup Job Feeds (Remotive, RemoteOK, Jobicy, Himalayas, WWR, HN)
  // =========================================================================
  console.log("\n--- Tier 2: Fetching Direct Open Tech Feeds (RemoteOK, Himalayas, WWR, Hacker News, Jobicy & Remotive) ---");
  
  const [remotiveJobs, remoteOkJobs, jobicyJobs, himalayasJobs, wwrJobs, hnHiringJobs] = await Promise.all([
    fetchRemotiveJobs(),
    fetchRemoteOKJobs(),
    fetchJobicyJobs(),
    fetchHimalayasJobs(),
    fetchWeWorkRemotelyJobs(),
    fetchHnHiringJobs(),
  ]);

  const directFeedJobs = [
    ...remotiveJobs,
    ...remoteOkJobs,
    ...jobicyJobs,
    ...himalayasJobs,
    ...wwrJobs,
    ...hnHiringJobs,
  ];
  console.log(`Tier 2 complete. Found ${directFeedJobs.length} remote startup tech listings from open feeds.`);

  for (const job of directFeedJobs) {
    if (!seenUrls.has(job.applyLink)) {
      seenUrls.add(job.applyLink);
      recordsToInsert.push(createProcessedJobRecord(job));
    }
  }

  const rapidApiKey = process.env.RAPIDAPI_KEY || "";
  if (rapidApiKey) {
    console.log("RAPIDAPI_KEY detected — fetching Google Jobs aggregations via JSearch...");
    const jsearchJobs = await fetchJSearchJobs(rapidApiKey);
    for (const job of jsearchJobs) {
      if (!seenUrls.has(job.applyLink)) {
        seenUrls.add(job.applyLink);
        recordsToInsert.push(createProcessedJobRecord(job));
      }
    }
  }

  // =========================================================================
  // TIER 3: Selective Firecrawl V2 Search (LinkedIn Posts, Wellfound, Aggregators)
  // =========================================================================
  if (firecrawlApiKey) {
    console.log(`\n--- Tier 3: Running Selective Firecrawl V2 Search (${FIRECRAWL_QUERIES.length} query groups) ---`);
    for (const q of FIRECRAWL_QUERIES) {
      try {
        console.log(`Fetching Firecrawl query: "${q.name}"...`);
        const response = await fetch("https://api.firecrawl.dev/v2/search", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${firecrawlApiKey}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            query: q.query,
            tbs: "qdr:w",
            limit: 100,
            sources: [{ type: "web" }],
          }),
        });

        if (!response.ok) continue;

        const resData = await response.json();
        const items: any[] = resData.data?.web || resData.data || [];

        for (const item of items) {
          const url = normalizeJobUrl(item.url || "");
          const title = item.title || "Software Engineer Opening";
          const snippet = item.description || item.snippet || "";

          if (!url || seenUrls.has(url)) continue;
          if (!isRelevantEngineeringTitle(title)) continue;
          seenUrls.add(url);

          const fullText = `${title} ${snippet}`;
          const emails = [...fullText.matchAll(EMAIL_REGEX)].map((m) => m[0]);
          const linkedInProfiles = [...fullText.matchAll(LINKEDIN_PROFILE_REGEX)].map((m) => m[0]);

          const validEmails = emails.filter(
            (e) => e && !e.includes("example.com") && !e.includes("support@") && !e.includes("privacy@")
          );

          let sourcePortal = "Web Aggregator";
          if (url.includes("wellfound.com")) sourcePortal = "Wellfound";
          else if (url.includes("hiringcafe.com")) sourcePortal = "HiringCafe";
          else if (url.includes("trueup.io")) sourcePortal = "TrueUp";
          else if (url.includes("naukri.com")) sourcePortal = "Naukri";
          else if (url.includes("instahyre.com")) sourcePortal = "Instahyre";
          else if (url.includes("linkedin.com")) sourcePortal = "LinkedIn";
          else if (url.includes("peerlist.io")) sourcePortal = "Peerlist";
          else if (url.includes("workatastartup.com")) sourcePortal = "YC WorkAtAStartup";
          else if (url.includes("ashbyhq.com")) sourcePortal = "Ashby";
          else if (url.includes("greenhouse.io")) sourcePortal = "Greenhouse";
          else if (url.includes("lever.co")) sourcePortal = "Lever";

          const company = extractRealCompanyName(title, snippet, url);
          const fullJobDescription = await fetchFullJobDescription(url, snippet, firecrawlApiKey);
          const freshness = calculateFreshness(item.metadata?.date || item.publishedDate);

          recordsToInsert.push(
            createProcessedJobRecord({
              jobTitle: title,
              company: company.slice(0, 80),
              location: "Pending Analysis",
              workMode: "Unspecified",
              applyLink: url,
              recruiterEmail: validEmails[0] || "",
              recruiterLinkedIn: linkedInProfiles[0] || "",
              sourcePortal: sourcePortal,
              dateScraped: todayStr,
              snippetSummary: fullJobDescription,
              postedAt: freshness.postedAt,
              ageHours: freshness.ageHours,
              freshnessScore: freshness.freshnessScore,
            })
          );
        }
      } catch (err) {
        console.error(`Error processing query group "${q.name}":`, err);
      }
    }
  }

  console.log(`\nDiscovered ${recordsToInsert.length} total fresh 24h job listings across all 3 tiers.`);

  // 2. Insert into SQLite Database (Zero record limits, permanent local storage)
  const insertResult = jobDb.insertJobs(recordsToInsert);
  insertedCount = insertResult.inserted.length;
  totalFound = recordsToInsert.length;
  console.log(`✅ Saved ${insertedCount} new records into SQLite (Skipped ${insertResult.skipped} existing).`);
}

  // 3. AI Screening Evaluation for Pending Jobs (Gemini 3.5 Flash-Lite Free 500 RPD)
  let evaluatedCount = 0;
  if (options.skipGpt) {
    console.log("ℹ️  AI evaluation skipped via --skip-gpt / option.");
  } else {
    const pendingJobs = jobDb.getPendingJobs(options.gptBatchLimit);
    console.log(`\n🚦 Pre-Filter Screening Summary:`);
    console.log(`  - 🟢 Plausible Jobs to Evaluate: ${pendingJobs.length}`);

    if (pendingJobs.length > 0) {
      const candidateSummary = await getCandidateSummary();
      if (!candidateSummary) {
        console.warn("Candidate summary empty. Skipping AI evaluation.");
      } else {
        const geminiApiKey = process.env.GEMINI_API_KEY || "";

        if (geminiApiKey) {
          console.log(`\n✨ Running Real-Time AI Screening via Gemini 3.5 Flash-Lite (${pendingJobs.length} jobs | 500 RPD Free Quota)...`);
          const gemini = new GeminiEvaluator(geminiApiKey, "gemini-3.5-flash-lite");
          try {
            await gemini.evaluateBatchConcurrent(
              pendingJobs.map((j) => ({
                ...j,
                id: j.id,
              })),
              candidateSummary,
              2,
              (job, evaluation) => {
                if (job.id) {
                  jobDb.updateJobEvaluation(Number(job.id), evaluation);
                  evaluatedCount++;
                }
              }
            );
            console.log(`✅ Evaluated & saved ${evaluatedCount} jobs into SQLite with full AI Fit Ratings & Pros/Cons!`);
          } catch (err: any) {
            if (err instanceof GeminiDailyQuotaExhaustedError || err?.name === "GeminiDailyQuotaExhaustedError") {
              console.warn(`\n🛑 [Gemini API] Daily Quota Limit (500 RPD) reached!`);
              console.warn(`   - Evaluated & saved: ${evaluatedCount} jobs before limit`);
              console.warn(`   - Remaining un-evaluated pending jobs will remain in DB for tomorrow's run.`);
              console.warn(`   - Gracefully stopping AI evaluation to prevent API spam.`);
            } else {
              console.error("AI screening batch error:", err);
            }
          }
        } else {
          console.warn("GEMINI_API_KEY not set. Skipping AI evaluation; jobs stay Pending.");
        }
      }
    }
  }

  return {
    success: true,
    insertedCount,
    totalFound,
    evaluatedCount,
  };
}
