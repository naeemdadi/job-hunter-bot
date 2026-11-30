import type { JobListing } from "./job_types.ts";
import { type LocationEligibility, LOCATION_CONFIG } from "./config.ts";

/**
 * Hard Gate & Rule-Based Filter Engine
 * 
 * Runs deterministic rule-based checks BEFORE invoking GPT.
 * Ineligible jobs are marked as SKIP immediately with 0 OpenAI tokens spent.
 */

export type ExperienceRequirement = {
  years: number;
  type: "required" | "preferred" | "unknown";
  evidence: string;
};

export type PreFilterBucket =
  | "Bucket A (Evaluate)"
  | "Bucket B (Conditional)"
  | "Bucket C (Rejected)";

export interface PreFilterResult {
  eligible: boolean;
  bucket: PreFilterBucket;
  reasons: string[];
  confidence: number;
  decision: "APPLY" | "MAYBE" | "SKIP";
  passed: boolean;
  reason?: string;
  matchedRule?: string;
  experienceRequirement?: ExperienceRequirement | null;
  locationEligibility?: LocationEligibility;
  positiveSignals: string[];
  softPenalties: string[];
}

export type HardGateResult = PreFilterResult;

export interface HardGateConfig {
  workAuthPatterns: RegExp[];
  geoExclusionPatterns: RegExp[];
  juniorPatterns: RegExp[];
  onsiteNonIndiaPatterns: RegExp[];
  positiveSignals: { label: string; pattern: RegExp }[];
  softPenalties: { label: string; pattern: RegExp }[];
}

/**
 * Target / Protected titles that are safe from false-positive junior title rejection
 */
export const TARGET_SAFE_TITLES = [
  /\b(software engineer ii|software engineer 2|software engineer iii|software engineer 3)\b/i,
  /\b(senior software engineer|senior product engineer|senior full stack|senior backend|senior frontend)\b/i,
  /\b(sde[-\s]*2|sde[-\s]*3|sde[-\s]*ii|sde[-\s]*iii)\b/i,
  /\b(product engineer|full[-\s]*stack engineer|founding engineer|lead engineer|staff engineer)\b/i,
  /\b(software engineer)\b/i,
];

export const DEFAULT_HARD_GATE_CONFIG: HardGateConfig = {
  // 1. Work Authorization, Clearance & Strict Citizenship Restrictions
  workAuthPatterns: [
    /\b(u\.?s\.?\s*citizenship\s*(required|is required|only))\b/i,
    /\b(must be (a )?u\.?s\.?\s*citizen)\b/i,
    /\b(green\s*card\s*(holder|required|only))\b/i,
    /\b(permanent\s*resident\s*(only|required))\b/i,
    /\b(must be legally authorized to work in the (u\.?s\.?|united states|eu|uk))\b/i,
    /\b(authorized to work in the (u\.?s\.?|united states|uk|eu) without (visa )?sponsorship)\b/i,
    /\b(no (c2c|corp[-\s]to[-\s]corp|visa\s*sponsorship))\b/i,
    /\b(unable to (sponsor|provide visa sponsorship))\b/i,
    /\b(security\s*clearance|active\s*(secret|top\s*secret|ts\/sci)\s*clearance|dod\s*clearance)\b/i,
    /\b(w2\s*only|w-2\s*only)\b/i,
    /\b(must (reside|live|be located|be based) in (the )?(u\.?s\.?|united states|uk|canada|germany|france|americas|europe|israel|latam))\b/i,
    /\b(must be located in (the )?(americas|europe|israel|latam|north america|south america))\b/i,
  ],

  // 2. Geographic & Explicit Exclusions
  geoExclusionPatterns: [
    /\b(not hiring in (india|asia|apac))\b/i,
    /\b(excluding (candidates in )?(india|asia|apac))\b/i,
    /\b(no candidates (from|in) (india|asia))\b/i,
    /\b(u\.?s\.?\s*only|usa\s*only|united states\s*only|north america\s*only|latam\s*only|europe\s*only|eu\s*only|uk\s*only)\b/i,
    /\b(americas,?\s*europe,?\s*(or\s*)?israel)\b/i,
  ],

  // 3. Junior & Ineligible Seniority
  juniorPatterns: [
    /\b(intern|internship|interns)\b/i,
    /\b(fresher|freshers|trainee|trainees)\b/i,
    /\b(0[-\s]1\s*years?|0[-\s]2\s*years?|1[-\s]2\s*years?|1\+?\s*years?\s*(of\s*)?experience)\b/i,
    /\b(entry[-\s]*level|graduate[-\s]*program|graduate[-\s]*engineer|new\s*grad|co-op)\b/i,
    /\b(recent\s*graduate|college\s*graduate)\b/i,
    /\b(junior\s*developer|jr\.?\s*software|junior\s*engineer|junior\s*full\s*stack|associate\s*software\s*engineer)\b/i,
    // Ineligible Specializations & Management (Hard Gate Rejections)
    /\b(engineering manager|manager,?\s*(?:software|engineering|site reliability|sre|platform|infrastructure|devops|data|cloud)|director(?: of)? (?:software|engineering)|vp(?: of)? (?:software|engineering)|head of (?:software|engineering))\b/i,
    /\b(salesforce|salesforce cpq|servicenow|workday developer|sap developer|abap|netsuite|business systems|gtm tech)\b/i,
    /\b(solutions architect|partner (?:solutions )?architect|consulting engineer|customer architect|advisory (?:solutions )?architect|pre-sales|presales)\b/i,
    /\b(security (?:software )?engineer|product security|appsec|application security|information security|infosec|cyber\s*security|penetration tester|soc analyst)\b/i,
    /\b(developer advocate|developer relations|devrel|technical evangelist)\b/i,
  ],

  // 4. On-site / Hybrid located outside India
  onsiteNonIndiaPatterns: [
    /\b(on-site|onsite|in-office)\b/i,
  ],

  // 5. Positive Signals (Stack, Domain, Work Culture)
  positiveSignals: [
    { label: "TypeScript", pattern: /\b(typescript|ts)\b/i },
    { label: "Next.js", pattern: /\b(next\.?js|nextjs)\b/i },
    { label: "React", pattern: /\b(react|react\.?js)\b/i },
    { label: "Node.js", pattern: /\b(node|node\.?js|express)\b/i },
    { label: "PostgreSQL", pattern: /\b(postgres|postgresql)\b/i },
    { label: "AI / LLM", pattern: /\b(ai|llm|openai|gpt|rag|langchain|anthropic|claude)\b/i },
    { label: "SaaS", pattern: /\b(saas|b2b)\b/i },
    { label: "Stripe", pattern: /\b(stripe|billing|payments)\b/i },
    { label: "Cloudflare", pattern: /\b(cloudflare|workers|r2|kv)\b/i },
    { label: "AWS", pattern: /\b(aws|amazon web services)\b/i },
    { label: "Founding / Early Engineer", pattern: /\b(founding engineer|early engineer|lead engineer)\b/i },
    { label: "Product Engineering", pattern: /\b(product engineer|product-minded|end-to-end ownership)\b/i },
    { label: "Async / Distributed", pattern: /\b(async|distributed team|worldwide remote|remote-first)\b/i },
  ],

  // 6. Soft Penalties (Adjacent Stack / Timezone Gaps)
  softPenalties: [
    { label: "Python Primary", pattern: /\b(python|django|fastapi|flask)\b/i },
    { label: "Go Primary", pattern: /\b(golang|go)\b/i },
    { label: "Java / Spring", pattern: /\b(java|spring boot)\b/i },
    { label: "Ruby / Rails", pattern: /\b(ruby|rails|ruby on rails)\b/i },
    { label: "PHP / Laravel", pattern: /\b(php|laravel)\b/i },
    { label: "PST Synchronous Core Hours", pattern: /\b(pst core hours|pacific time core hours|9am-5pm pst)\b/i },
  ],
};

export interface LocationClassificationResult {
  eligibility: LocationEligibility;
  matchedCity?: string;
  isTargetCity: boolean;
  isRemote: boolean;
  reason: string;
}

/**
 * Classifies location into:
 * - "remote-worldwide"
 * - "remote-india"
 * - "target-city" (Vadodara, Ahmedabad, Pune, Hyderabad, Bangalore)
 * - "non-target-india" (Mumbai, Delhi, Noida, Gurgaon, Chennai, etc. on-site)
 * - "other-country" (Foreign on-site / restricted)
 * - "unknown"
 */
export function classifyLocationEligibility(
  location: string,
  text: string,
  config = LOCATION_CONFIG
): LocationClassificationResult {
  const locLower = (location || "").toLowerCase().trim();
  const textLower = (text || "").toLowerCase();
  const combined = `${locLower} ${textLower}`;

  const isExplicitRemote = /\b(remote|worldwide|work from anywhere|anywhere|wfh|work from home|distributed)\b/i.test(combined);

  // 1. Check for Worldwide Remote
  if (
    /\b(worldwide|anywhere|global|all countries|work from anywhere|remote\s*-\s*global)\b/i.test(locLower) ||
    (/\bremote\b/i.test(locLower) && /\b(worldwide|anywhere|globally|all countries)\b/i.test(textLower))
  ) {
    return {
      eligibility: "remote-worldwide",
      isTargetCity: false,
      isRemote: true,
      reason: "Remote — Worldwide (open globally)",
    };
  }

  // 2. Check for Remote India / APAC / Europe
  if (
    /\b(remote\s*-\s*india|india\s*remote|remote\s*in\s*india|remote\s*,\s*india|remote\s*\(\s*india\s*\))\b/i.test(combined) ||
    (/\bremote\b/i.test(locLower) && /\b(india|asia|apac|emea|europe)\b/i.test(locLower))
  ) {
    return {
      eligibility: "remote-india",
      isTargetCity: false,
      isRemote: true,
      reason: "Remote — India / APAC eligible",
    };
  }

  // 3. Check if location matches a Target Indian City (Vadodara, Ahmedabad, Pune, Hyderabad, Bangalore)
  for (const alias of config.targetIndiaCityAliases) {
    const cityRegex = new RegExp(`\\b${alias}\\b`, "i");
    if (cityRegex.test(locLower) || cityRegex.test(textLower)) {
      return {
        eligibility: "target-city",
        matchedCity: alias,
        isTargetCity: true,
        isRemote: isExplicitRemote,
        reason: `Target Indian location matched: ${alias.toUpperCase()}${isExplicitRemote ? " (Remote/Hybrid)" : " (Office/On-site)"}`,
      };
    }
  }

  // 4. Check if location is an Excluded/Non-Target Indian City (and NOT remote)
  for (const city of config.excludedIndiaCities) {
    const cityRegex = new RegExp(`\\b${city}\\b`, "i");
    if (cityRegex.test(locLower)) {
      if (isExplicitRemote) {
        return {
          eligibility: "remote-india",
          isTargetCity: false,
          isRemote: true,
          reason: `Remote position based in India (${city})`,
        };
      }
      return {
        eligibility: "non-target-india",
        matchedCity: city,
        isTargetCity: false,
        isRemote: false,
        reason: `Strictly on-site/hybrid in non-target Indian city: ${city.toUpperCase()} (no remote option)`,
      };
    }
  }

  // 5. If it says "Remote" in general and has no strict US/foreign restriction
  if (isExplicitRemote && !/\b(us only|u\.?s\.?\s*only|usa only|united states only|uk only|canada only)\b/i.test(combined)) {
    return {
      eligibility: "remote-worldwide",
      isTargetCity: false,
      isRemote: true,
      reason: "Remote position with no geographic exclusion",
    };
  }

  // 6. Check for Foreign Location (US, UK, Germany, etc.)
  const foreignLocations = /\b(united states|usa|us|uk|london|san francisco|sf|ny|new york|seattle|austin|berlin|toronto|sydney|singapore|dublin|canada|germany|france|australia)\b/i;
  if (foreignLocations.test(locLower)) {
    return {
      eligibility: "other-country",
      isTargetCity: false,
      isRemote: isExplicitRemote,
      reason: `Foreign on-site or restricted position in ${location}`,
    };
  }

  // 7. Generic India mention
  if (/\bindia\b/i.test(locLower)) {
    return {
      eligibility: isExplicitRemote ? "remote-india" : "target-city",
      isTargetCity: true,
      isRemote: isExplicitRemote,
      reason: `India location (${location})`,
    };
  }

  return {
    eligibility: "unknown",
    isTargetCity: false,
    isRemote: isExplicitRemote,
    reason: `Location unclassified: ${location}`,
  };
}

/**
 * Patterns that indicate the sentence is talking about team/company background rather than candidate requirements
 */
const FALSE_POSITIVE_CONTEXTS = [
  /\b(our team|the team|team of|our engineers|our developers|we have|company has|founded|years in business|years of industry leadership)\b/i,
  /\b(work with|collaborate with|partner with)\s+(?:a|the)?\s*team\s+(?:where|with|of)\b/i,
  /\bteam where several engineers have\b/i,
];

/**
 * Extracts candidate experience requirements from text using surrounding sentence context.
 */
export function extractExperienceRequirements(text: string): ExperienceRequirement[] {
  if (!text) return [];

  // Split into sentences and bullet points
  const rawSentences = text
    .replace(/\r\n/g, "\n")
    .split(/(?:\n+|(?<=[.!?])\s+)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 5);

  const results: ExperienceRequirement[] = [];

  // Regex patterns targeting candidate experience requirements
  const expRegexes = [
    // "8+ years of experience building distributed systems"
    // "5+ years of software development / React experience"
    /(\d+)(?:\s*(?:-|to)\s*(\d+))?\+?\s*(?:years?|yrs?)(?:\s+of)?(?:\s+[\w\s/-]{1,30})?\s+(?:experience|exp|background|development|engineering|building|track record)/i,
    // "minimum 5 years", "at least 5 years", "require 5+ years", "looking for 5+ years"
    /(?:minimum|at least|require[sd]?|looking for|with)\s*(\d+)(?:\s*(?:-|to)\s*(\d+))?\+?\s*(?:years?|yrs?)/i,
    // "5+ years working with..."
    /(\d+)(?:\s*(?:-|to)\s*(\d+))?\+?\s*(?:years?|yrs?)\s+(?:working|building|developing|coding|in\s+software)/i,
  ];

  for (const sentence of rawSentences) {
    // 1. Check if sentence is a false positive (e.g. describing existing team/company, not candidate)
    let isFalsePositive = false;
    for (const fpPattern of FALSE_POSITIVE_CONTEXTS) {
      if (fpPattern.test(sentence)) {
        isFalsePositive = true;
        break;
      }
    }
    if (isFalsePositive) continue;

    // 2. Test experience patterns
    for (const regex of expRegexes) {
      const match = sentence.match(regex);
      if (match) {
        const minYears = parseInt(match[1], 10);
        if (isNaN(minYears) || minYears <= 0 || minYears > 30) continue;

        // Determine requirement type
        let type: "required" | "preferred" | "unknown" = "unknown";
        if (/\b(prefer|preferred|nice to have|bonus|plus|ideal|advantage)\b/i.test(sentence)) {
          type = "preferred";
        } else if (/\b(must have|require[sd]?|minimum|at least|requirements?|qualifications?|looking for|seeking)\b/i.test(sentence)) {
          type = "required";
        }

        results.push({
          years: minYears,
          type,
          evidence: sentence.replace(/\s+/g, " ").trim(),
        });
        break; // Match first per sentence
      }
    }
  }

  return results;
}

/**
 * Returns the primary required experience requirement (highest required or first discovered)
 */
export function getPrimaryExperienceRequirement(text: string): ExperienceRequirement | null {
  const reqs = extractExperienceRequirements(text);
  if (reqs.length === 0) return null;

  // Prioritize "required" over "unknown" or "preferred"
  const requiredOnly = reqs.filter((r) => r.type === "required");
  if (requiredOnly.length > 0) {
    return requiredOnly[0];
  }

  return reqs[0];
}

/**
 * Deterministically pre-filters a job listing before calling GPT.
 * Rejects obvious junior/intern listings, US/EU work auth restrictions, and non-India on-site roles.
 */
export function preFilterJob(
  job: Partial<JobListing>,
  config: HardGateConfig = DEFAULT_HARD_GATE_CONFIG
): PreFilterResult {
  const title = job.jobTitle || "";
  const location = job.location || "";
  const snippet = job.snippetSummary || "";
  const fullText = `${title} | Location: ${location} | ${snippet}`;
  const reasons: string[] = [];

  // Extract contextual experience requirement
  const expReq = getPrimaryExperienceRequirement(snippet || fullText);

  // Filter 1: Check Junior / Intern Patterns (Title & Snippet)
  for (const pattern of config.juniorPatterns) {
    if (pattern.test(title) || pattern.test(snippet)) {
      const reason = `Junior / Entry-level requirement detected (${pattern.source})`;
      reasons.push(reason);
      return {
        eligible: false,
        bucket: "Bucket C (Rejected)",
        passed: false,
        decision: "SKIP",
        reasons,
        reason: "Junior / Intern role detected (Target: Senior / SDE-2+ / Founding Engineer)",
        confidence: 0.98,
        matchedRule: pattern.source,
        experienceRequirement: expReq,
        positiveSignals: [],
        softPenalties: [],
      };
    }
  }

  // Filter 1B: If required experience is explicitly 0-1 or 1-2 years and type is required
  if (expReq && expReq.type === "required" && expReq.years <= 2 && !/\b(senior|lead|staff|founding)\b/i.test(title)) {
    const reason = `Under-leveled role detected: Requires only ${expReq.years} years experience ("${expReq.evidence}")`;
    reasons.push(reason);
    return {
      eligible: false,
      bucket: "Bucket C (Rejected)",
      passed: false,
      decision: "SKIP",
      reasons,
      reason,
      confidence: 0.95,
      matchedRule: `experience_lt_2y: ${expReq.years}`,
      experienceRequirement: expReq,
      positiveSignals: [],
      softPenalties: [],
    };
  }

  // Filter 1C: Check Over-Seniority (10+ / 12+ / 15+ years required) or Non-coding Executive Roles
  const executivePattern = /\b(director of engineering|vp of engineering|vice president|chief technology officer|cto|scrum master|project manager)\b/i;
  if (executivePattern.test(title)) {
    const reason = `Executive / Non-coding management title detected: ${title}`;
    reasons.push(reason);
    return {
      eligible: false,
      bucket: "Bucket C (Rejected)",
      passed: false,
      decision: "SKIP",
      reasons,
      reason,
      confidence: 0.95,
      matchedRule: "executive_non_coding_role",
      experienceRequirement: expReq,
      positiveSignals: [],
      softPenalties: [],
    };
  }

  if (expReq && (expReq.type === "required" || expReq.type === "unknown") && expReq.years >= 10) {
    const reason = `Over-seniority requirement detected: Requires ${expReq.years}+ years experience ("${expReq.evidence}")`;
    reasons.push(reason);
    return {
      eligible: false,
      bucket: "Bucket C (Rejected)",
      passed: false,
      decision: "SKIP",
      reasons,
      reason,
      confidence: 0.92,
      matchedRule: `experience_gte_10y: ${expReq.years}`,
      experienceRequirement: expReq,
      positiveSignals: [],
      softPenalties: [],
    };
  }

  // Filter 2: Check Work Authorization / Security Clearance / US-Only
  for (const pattern of config.workAuthPatterns) {
    if (pattern.test(fullText)) {
      const reason = `Requires US/EU citizenship, work authorization, security clearance, or specific residency (${pattern.source})`;
      reasons.push(reason);
      return {
        eligible: false,
        bucket: "Bucket C (Rejected)",
        passed: false,
        decision: "SKIP",
        reasons,
        reason: "Requires US/EU citizenship, work authorization, security clearance, or specific residency",
        confidence: 0.99,
        matchedRule: pattern.source,
        experienceRequirement: expReq,
        positiveSignals: [],
        softPenalties: [],
      };
    }
  }

  // Filter 3: Check Geographic Exclusion
  for (const pattern of config.geoExclusionPatterns) {
    if (pattern.test(fullText)) {
      const reason = `Geographic restriction excludes India or strictly limits to US-only (${pattern.source})`;
      reasons.push(reason);
      return {
        eligible: false,
        bucket: "Bucket C (Rejected)",
        passed: false,
        decision: "SKIP",
        reasons,
        reason: "Geographic restriction excludes India or strictly limits to US-only",
        confidence: 0.98,
        matchedRule: pattern.source,
        experienceRequirement: expReq,
        positiveSignals: [],
        softPenalties: [],
      };
    }
  }

  // Location classification
  const locResult = classifyLocationEligibility(location, snippet || fullText);

  // Filter 4: Check Non-Target Indian City On-site (e.g. Mumbai, Delhi, Noida, Gurgaon, Chennai on-site without remote)
  if (locResult.eligibility === "non-target-india") {
    const reason = `Non-target Indian city on-site/hybrid requirement: ${locResult.reason}`;
    reasons.push(reason);
    return {
      eligible: false,
      bucket: "Bucket C (Rejected)",
      passed: false,
      decision: "SKIP",
      reasons,
      reason,
      confidence: 0.96,
      matchedRule: `non_target_city: ${locResult.matchedCity}`,
      experienceRequirement: expReq,
      locationEligibility: locResult.eligibility,
      positiveSignals: [],
      softPenalties: [],
    };
  }

  // Filter 5: Check Foreign On-site / Hybrid without Remote
  if (locResult.eligibility === "other-country" && !locResult.isRemote) {
    const reason = `Strict foreign on-site/hybrid requirement in ${location} with no remote option`;
    reasons.push(reason);
    return {
      eligible: false,
      bucket: "Bucket C (Rejected)",
      passed: false,
      decision: "SKIP",
      reasons,
      reason,
      confidence: 0.98,
      matchedRule: "foreign_onsite_check",
      experienceRequirement: expReq,
      locationEligibility: locResult.eligibility,
      positiveSignals: [],
      softPenalties: [],
    };
  }

  // Extract Positive Signals & Soft Penalties for Passed Jobs
  const positiveSignals: string[] = [];
  for (const sig of config.positiveSignals) {
    if (sig.pattern.test(fullText)) {
      positiveSignals.push(sig.label);
    }
  }

  const softPenalties: string[] = [];
  for (const pen of config.softPenalties) {
    if (pen.pattern.test(fullText)) {
      softPenalties.push(pen.label);
    }
  }

  // Determine Bucket A (High-Priority Evaluate) vs Bucket B (Conditional)
  const isHighConfidenceLocation =
    locResult.eligibility === "remote-worldwide" ||
    locResult.eligibility === "remote-india" ||
    locResult.eligibility === "target-city";

  const bucket: PreFilterBucket =
    isHighConfidenceLocation && (positiveSignals.length > 0 || /\b(product engineer|full[-\s]*stack|software engineer|frontend|backend|ai engineer)\b/i.test(title))
      ? "Bucket A (Evaluate)"
      : "Bucket B (Conditional)";

  return {
    eligible: true,
    bucket,
    passed: true,
    decision: "MAYBE", // Pre-GPT status for passed jobs
    reasons: [
      bucket === "Bucket A (Evaluate)"
        ? "Bucket A: High-priority candidate (Remote India/WW or Target City + Relevant Stack)"
        : "Bucket B: Conditional candidate (Evaluate if batch budget permits)",
    ],
    confidence: bucket === "Bucket A (Evaluate)" ? 0.92 : 0.75,
    experienceRequirement: expReq,
    locationEligibility: locResult.eligibility,
    positiveSignals,
    softPenalties,
  };
}

/**
 * Backward-compatible alias for preFilterJob
 */
export const evaluateHardGate = preFilterJob;
