/**
 * Job Hunter Bot Configuration
 * 
 * Edit this file to customize target companies, search queries, 
 * candidate preferences, and GPT evaluation instructions.
 */

export interface AtsCompany {
  name: string;
  platform: "greenhouse" | "lever" | "ashby";
  slug: string;
  tier?: "A" | "B" | "C";
}

export interface SearchConfig {
  targetAtsCompanies: AtsCompany[];
  juniorExclusions: string[];
  jsearchQueries: string[];
  firecrawlQueries: {
    name: string;
    query: string;
  }[];
}

export interface GptEvaluationConfig {
  model: string;
  temperature: number;
  systemPrompt: string;
}

/**
 * ============================================================================
 * 3-TIER COMPANY STRATEGY
 * ============================================================================
 * 
 * Tier A — Dream / Top Tech (High competition, established developer brands)
 * Tier B — High-Probability Domain Matches (AI SaaS, DevTools, Web Infra, Creator/Fintech)
 * Tier C — Hidden Opportunities (Early-stage startups hiring Founding / Product Engineers)
 */

export const TIER_A_DREAM_COMPANIES: AtsCompany[] = [
  { name: "BrowserStack", platform: "greenhouse", slug: "browserstack", tier: "A" },
  { name: "Chargebee", platform: "lever", slug: "chargebee", tier: "A" },
  { name: "Turvo", platform: "lever", slug: "turvo", tier: "A" },
  // { name: "Circle.so", platform: "greenhouse", slug: "circleso", tier: "A" },
];

export const TIER_B_HIGH_PROBABILITY_COMPANIES: AtsCompany[] = [
  // ── Indian Product Leaders & Unicorns (High Local Hiring Intent) ──
  { name: "Freshworks", platform: "greenhouse", slug: "freshworks", tier: "B" },
  { name: "Razorpay", platform: "greenhouse", slug: "razorpay", tier: "B" },
  { name: "Hasura", platform: "greenhouse", slug: "hasura", tier: "B" },
  // { name: "Postman", platform: "greenhouse", slug: "postman", tier: "B" },
  { name: "PhonePe", platform: "greenhouse", slug: "phonepe", tier: "B" },
  { name: "Meesho", platform: "greenhouse", slug: "meesho", tier: "B" },
  { name: "Groww", platform: "greenhouse", slug: "groww", tier: "B" },
  { name: "CleverTap", platform: "greenhouse", slug: "clevertap", tier: "B" },
  { name: "Darwinbox", platform: "greenhouse", slug: "darwinbox", tier: "B" },
  { name: "Juspay", platform: "greenhouse", slug: "juspay", tier: "B" },
  { name: "Zepto", platform: "greenhouse", slug: "zepto", tier: "B" },
  { name: "CRED", platform: "greenhouse", slug: "cred", tier: "B" },
  { name: "Swiggy", platform: "greenhouse", slug: "swiggy", tier: "B" },
  { name: "SigNoz", platform: "greenhouse", slug: "signoz", tier: "B" },
  { name: "Locofy", platform: "greenhouse", slug: "locofy", tier: "B" },
  { name: "Harness", platform: "greenhouse", slug: "harness", tier: "B" },
  { name: "Dremio", platform: "greenhouse", slug: "dremio", tier: "B" },
  { name: "Infracloud", platform: "greenhouse", slug: "infracloud", tier: "B" },
  { name: "Sprinklr", platform: "lever", slug: "sprinklr", tier: "B" },
  { name: "Zeta", platform: "lever", slug: "zeta", tier: "B" },
  { name: "Khatabook", platform: "lever", slug: "khatabook", tier: "B" },
  { name: "HackerEarth", platform: "lever", slug: "hackerearth", tier: "B" },
  { name: "ThoughtSpot", platform: "lever", slug: "thoughtspot", tier: "B" },
  { name: "Navan", platform: "lever", slug: "navan", tier: "B" },

  // ── Global Async / Remote-First Teams with High India Conversion ──
  { name: "Deel", platform: "greenhouse", slug: "deel", tier: "B" },
  { name: "Canonical", platform: "greenhouse", slug: "canonical", tier: "B" },
  { name: "Hotjar", platform: "greenhouse", slug: "hotjar", tier: "B" },
  { name: "Automattic", platform: "greenhouse", slug: "automattic", tier: "B" },
  { name: "Zapier", platform: "greenhouse", slug: "zapier", tier: "B" },
  { name: "Supabase", platform: "lever", slug: "supabase", tier: "B" },
  { name: "Cal.com", platform: "ashby", slug: "cal", tier: "B" },
  { name: "Dub.co", platform: "ashby", slug: "dub", tier: "B" },
  { name: "Langfuse", platform: "ashby", slug: "langfuse", tier: "B" },
  { name: "Upstash", platform: "ashby", slug: "upstash", tier: "B" },
  { name: "Mintlify", platform: "ashby", slug: "mintlify", tier: "B" },
  { name: "Liveblocks", platform: "ashby", slug: "liveblocks", tier: "B" },
  { name: "Novu", platform: "ashby", slug: "novu", tier: "B" },
  { name: "Unkey", platform: "ashby", slug: "unkey", tier: "B" },
  { name: "Fern", platform: "ashby", slug: "buildwithfern", tier: "B" },
  { name: "Cosuno", platform: "ashby", slug: "cosuno", tier: "B" },
];

export const TIER_C_EARLY_STAGE_COMPANIES: AtsCompany[] = [
  // Fast-growing YC / AI / Lean Startups (High Founder Access)
  { name: "Builder.io", platform: "ashby", slug: "builderio", tier: "C" },
  { name: "Vapi", platform: "ashby", slug: "vapi", tier: "C" },
  { name: "Tavily", platform: "ashby", slug: "tavily", tier: "C" },
  { name: "Exa", platform: "ashby", slug: "exa", tier: "C" },
  { name: "Val Town", platform: "ashby", slug: "valtown", tier: "C" },
  { name: "Daytona", platform: "ashby", slug: "daytona", tier: "C" },
];

/**
 * Combined list for direct ATS crawling (Tier A + Tier B + Tier C)
 */
export const TARGET_ATS_COMPANIES: AtsCompany[] = [
  ...TIER_A_DREAM_COMPANIES,
  ...TIER_B_HIGH_PROBABILITY_COMPANIES,
  ...TIER_C_EARLY_STAGE_COMPANIES,
];

/**
 * Search exclusions and targeted query configurations (Tier 2 & Tier 3)
 */
export const JUNIOR_EXCLUSIONS = [
  "-intern",
  "-internship",
  "-trainee",
  "-fresher",
  "-junior",
  `-"entry level"`,
  `-"entry-level"`,
  `-"graduate"`,
  `-"new grad"`,
  `-"0-1 years"`,
  `-"0-2 years"`,
  `-"1-2 years"`,
  `-"1+ years"`,
];

const juniorExclusionStr = JUNIOR_EXCLUSIONS.join(" ");

/**
 * High-Density Search Queries explicitly targeted to candidate's modern web stack (TypeScript / React / Node / Next.js / Full Stack)
 */
export const JSEARCH_QUERIES = [
  // 1. Target Hub: Bangalore & Karnataka Tech (Modern Web / Full Stack)
  '("TypeScript" OR "React" OR "Node.js" OR "Next.js" OR "Full Stack") ("Bangalore" OR "Bengaluru") -Java -"C++" -.Net',

  // 2. Target Hub: Hyderabad & Pune (Modern Web / Backend / Full Stack)
  '("TypeScript" OR "React" OR "Node.js" OR "Next.js" OR "Full Stack" OR "Backend") ("Hyderabad" OR "Pune") -Java -"C++" -.Net',

  // 3. Target Hub: Ahmedabad & Vadodara & Gujarat (Local Geographic Advantage)
  '("TypeScript" OR "React" OR "Node.js" OR "Full Stack" OR "Web Developer") ("Ahmedabad" OR "Vadodara" OR "Gujarat")',

  // 4. High-Caliber India Remote Tech Startups
  '("TypeScript" OR "React" OR "Node.js" OR "Next.js" OR "Full Stack" OR "Founding Engineer") ("Remote India" OR "India Remote") -Java',

  // 5. Product & Founding Engineer Roles (High-Leverage Modern Web Stack)
  '("Founding Engineer" OR "Product Engineer" OR "Full Stack Engineer") ("TypeScript" OR "React" OR "Next.js" OR "Node.js") ("India" OR "Remote")',
];

export const FIRECRAWL_QUERIES = [
  {
    name: "Tier C: Early-Stage & YC Startups (Founding / Early / Product Engineer)",
    query: `(site:workatastartup.com/jobs OR site:peerlist.io/jobs OR site:wellfound.com/jobs) ("Founding Engineer" OR "Early Engineer" OR "Product Engineer" OR "Full Stack Engineer") ("TypeScript" OR "React" OR "Node.js" OR "Next.js" OR "PostgreSQL") ("Bangalore" OR "Bengaluru" OR "Hyderabad" OR "Pune" OR "Ahmedabad" OR "India" OR "Remote") ${juniorExclusionStr}`,
  },
  {
    name: "Tier B: High-Probability Product & SaaS Startups (Modern Web / Apps)",
    query: `("Software Engineer" OR "Full Stack Engineer" OR "Product Engineer" OR "Frontend Engineer" OR "Backend Engineer") ("TypeScript" OR "React" OR "Node.js" OR "Next.js" OR "PostgreSQL") ("Bangalore" OR "Hyderabad" OR "Pune" OR "Ahmedabad" OR "India" OR "Remote") -Java -"C++" ${juniorExclusionStr}`,
  },
  {
    name: "Tier C: Direct Founder & Hiring Manager Inbound (LinkedIn Posts / Peerlist)",
    query: `site:linkedin.com/posts ("hiring" OR "looking for") ("Product Engineer" OR "Full Stack Engineer" OR "Founding Engineer" OR "Frontend Engineer" OR "Backend Engineer") ("TypeScript" OR "React" OR "Node.js" OR "Next.js") ("Bangalore" OR "Hyderabad" OR "Pune" OR "Ahmedabad" OR "India" OR "Remote") ${juniorExclusionStr}`,
  },
  {
    name: "Modern ATS Boards Ecosystem (Ashby / Greenhouse / Lever Startups)",
    query: `(site:jobs.ashbyhq.com OR site:boards.greenhouse.io OR site:jobs.lever.co) ("Product Engineer" OR "Full Stack Engineer" OR "Founding Engineer" OR "Frontend Engineer" OR "Backend Engineer") ("TypeScript" OR "React" OR "Node.js" OR "Next.js") ("Bangalore" OR "Bengaluru" OR "Hyderabad" OR "Pune" OR "Ahmedabad" OR "India" OR "Remote") ${juniorExclusionStr}`,
  },
  {
    name: "Aggregators & Major Job Portals (Instahyre / Wellfound / Peerlist / Indeed)",
    query: `(site:instahyre.com/job-* OR site:peerlist.io/jobs OR site:wellfound.com/jobs OR site:in.indeed.com/viewjob) ("Full Stack Engineer" OR "Product Engineer" OR "Frontend Engineer" OR "Backend Engineer") ("TypeScript" OR "React" OR "Node.js" OR "Next.js") ("Bangalore" OR "Bengaluru" OR "Hyderabad" OR "Pune" OR "Ahmedabad" OR "India" OR "Remote") -Java ${juniorExclusionStr}`,
  },
];

/**
 * ============================================================================
 * LOCATION & INDIA CITY CONFIGURATION
 * ============================================================================
 */

export type LocationEligibility =
  | "remote-worldwide"
  | "remote-india"
  | "target-city"
  | "non-target-india"
  | "other-country"
  | "unknown";

export const LOCATION_CONFIG = {
  // Target Indian Cities allowed for On-site / Hybrid / Office presence
  targetIndiaLocations: {
    vadodara: ["vadodara", "baroda"],
    ahmedabad: ["ahmedabad"],
    pune: ["pune"],
    hyderabad: ["hyderabad"],
    bangalore: ["bangalore", "bengaluru"],
  } as Record<string, string[]>,

  targetIndiaCityAliases: [
    "vadodara",
    "baroda",
    "ahmedabad",
    "pune",
    "hyderabad",
    "bangalore",
    "bengaluru",
  ],

  // Non-target Indian cities to skip if position is strictly on-site / hybrid without remote
  excludedIndiaCities: [
    "mumbai",
    "delhi",
    "new delhi",
    "ncr",
    "noida",
    "greater noida",
    "gurgaon",
    "gurugram",
    "chennai",
    "kolkata",
    "jaipur",
    "chandigarh",
    "indore",
    "kochi",
    "coimbatore",
  ],

  allowRemote: true,

  remoteRestrictions: {
    allowWorldwide: true,
    allowIndia: true,
    allowAPAC: true,
    allowEurope: false,
    allowUS: false,
    allowCanada: false,
  },
};

/**
 * Calculates listing freshness based on post timestamp
 */
export function calculateFreshness(postedAtInput?: string | number | Date): {
  postedAt: string;
  ageHours: number;
  freshnessScore: number;
} {
  const now = Date.now();
  let postTimestamp = now;

  if (typeof postedAtInput === "number") {
    // Distinguish seconds vs milliseconds
    postTimestamp = postedAtInput < 10000000000 ? postedAtInput * 1000 : postedAtInput;
  } else if (typeof postedAtInput === "string" && postedAtInput.trim()) {
    const parsed = Date.parse(postedAtInput);
    if (!isNaN(parsed)) {
      postTimestamp = parsed;
    }
  } else if (postedAtInput instanceof Date) {
    postTimestamp = postedAtInput.getTime();
  }

  const ageMs = Math.max(0, now - postTimestamp);
  const ageHours = Math.round((ageMs / (1000 * 60 * 60)) * 10) / 10;

  // Freshness score (0 - 100):
  // < 6h: 100
  // 6 - 24h: 90 - 99
  // 24 - 48h: 75 - 89
  // 48 - 120h (5d): 50 - 74
  // 5d - 14d: 30 - 49
  // > 14d: 10 - 29
  let freshnessScore = 100;
  if (ageHours <= 6) {
    freshnessScore = 100;
  } else if (ageHours <= 24) {
    freshnessScore = Math.round(100 - ((ageHours - 6) / 18) * 10);
  } else if (ageHours <= 48) {
    freshnessScore = Math.round(90 - ((ageHours - 24) / 24) * 15);
  } else if (ageHours <= 120) {
    freshnessScore = Math.round(75 - ((ageHours - 48) / 72) * 25);
  } else if (ageHours <= 336) {
    freshnessScore = Math.round(50 - ((ageHours - 120) / 216) * 25);
  } else {
    freshnessScore = Math.max(5, Math.round(25 - ((ageHours - 336) / 336) * 20));
  }

  return {
    postedAt: new Date(postTimestamp).toISOString(),
    ageHours,
    freshnessScore,
  };
}

/**
 * Customizable GPT Evaluation Prompt & Criteria
 */
export const GPT_EVALUATION_CONFIG: GptEvaluationConfig = {
  model: "gpt-4o-mini",
  temperature: 0.1,
  systemPrompt: `You are an expert technical recruiter and engineering hiring manager vetting job postings on behalf of a software engineer.

=== OBJECTIVE ===
Evaluate the provided Job Description (JD) strictly against the candidate's profile, seniority, tech stack, location, and non-negotiables provided in the Candidate Profile summary. The Candidate Profile is the SINGLE SOURCE OF TRUTH for candidate background and preferences.

=== EVALUATION CRITERIA (Score each 0 - 100) ===

1. COMPANY NAME EXTRACTION:
- If the listing company name is missing or generic (such as "Company", "Jobs", "Remote", "Posts", "Web Aggregator"), extract the EXACT real hiring company name from the job title, URL, or body text (e.g., "Zentact", "Proliferate", "GitLab", "Docker", "Smarsh").

2. ELIGIBILITY & WORK AUTHORIZATION (0-100) — [GATEKEEPER]
- Determine \`remoteEligibility\`: "Worldwide" | "India" | "India-and-selected-countries" | "Europe" | "US" | "US-only" | "UK-only" | "EU-only" | "Other-restricted" | "Unknown".
- Check if the candidate's current location (as stated in their Candidate Profile) is eligible to work this role.
- *HARD REJECT RULE*: If the role requires citizenship / local residency / security clearance that the candidate does not possess, or is restricted to other countries (e.g., US-only without sponsorship), set:
  - \`candidateEligibility.eligible = false\`
  - \`overallScore < 40\`
  - \`decision = "SKIP"\`

3. SENIORITY & YEARS OF EXPERIENCE FIT (0-100) — [STRICT CALIBRATION]
Compare the JD experience requirement directly against the candidate's stated years of experience and target seniority in the Candidate Profile:
- SWEET SPOT (Score: 90 - 100): Roles matching the candidate's target seniority and within their experience band.
- OVER-LEVELED / SENIORITY STRETCH (Score: 30 - 60): Roles strictly requiring significantly more experience than the candidate has (e.g. 8+, 10+, 12+ years / Staff / Principal / Director). DO NOT mark over-leveled stretch roles as "APPLY NOW" or score > 75. Penalize Experience score (30-55) and mark decision as "CONSIDER", "MAYBE", or "SKIP".
- UNDER-LEVELED (Score: 10 - 25): Junior/entry-level/internship roles below the candidate's minimum target seniority. Set decision = "SKIP".

4. TECHNICAL STACK FIT (0-100)
Measure overlap between the JD required/preferred technologies and the candidate's primary and secondary tech stack defined in the Candidate Profile.

5. ROLE ARCHETYPE & PRODUCT SCOPE (0-100)
Classify \`roleType\` and evaluate how well the scope aligns with the candidate's past production projects and stated target roles (Product Engineer, Full Stack, Founding Engineer, Backend, etc.).

6. LOCATION & TIMEZONE OVERLAP (0-100)
Assess async vs synchronous timezone feasibility between the company/team and the candidate's time zone.

=== FINAL DECISION & OVERALL SCORE ===
- "APPLY" (Overall Score 80 - 100): Strong match, eligible, seniority sweet spot, high tech overlap.
- "MAYBE" (Overall Score 65 - 79): Potential fit, stretch role, or requires verifying contractor/timezone details.
- "SKIP" (Overall Score < 65): Ineligible, major seniority disconnect (8+ year Staff hard bar or 0-2y junior), or poor stack alignment.

Respond strictly according to the provided JSON Schema.`,
};
