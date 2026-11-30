import type { JobListing } from "./job_types.ts";

/**
 * Standard structured output from both Gemini and OpenAI evaluation models.
 */
export interface JobEvaluationResult {
  decision: "APPLY" | "MAYBE" | "SKIP";
  priorityTier: "APPLY NOW" | "APPLY" | "CONSIDER" | "MAYBE" | "LOW PRIORITY";
  fitRating: number;
  overallScore: number;
  confidence: number;
  scores: {
    technical: number;
    experience: number;
    roleScope: number;
    location: number;
    domain: number;
  };
  experienceRequirement: {
    years: number;
    required: boolean;
  };
  roleType: string;
  remoteEligibility: string;
  candidateEligibility: {
    eligible: boolean;
    confidence: number;
    reason: string;
  };
  extractedLocation?: string;
  extractedWorkMode?: "Remote" | "Hybrid" | "On-site" | "Unspecified";
  companyName?: string;
  techStack?: string;
  analysis?: {
    stackAlignment?: string;
    seniorityFit?: string;
    eligibility?: string;
    roleAlignment?: string;
  };
  greenFlags?: string[];
  redFlags?: string[];
  recommendedAction?: string;
}

/**
 * Canonical property schema definitions shared between OpenAI and Gemini
 */
export const EVALUATION_SCHEMA_PROPERTIES = {
  decision: {
    type: "string",
    enum: ["APPLY", "MAYBE", "SKIP"],
    description:
      "Final decision: APPLY (high match & eligible from India), MAYBE (borderline/verify details), SKIP (ineligible, US-only auth required, or poor match)",
  },
  priorityTier: {
    type: "string",
    enum: ["APPLY NOW", "APPLY", "CONSIDER", "MAYBE", "LOW PRIORITY"],
    description:
      "Action priority: APPLY NOW (90+), APPLY (85-89), CONSIDER (78-84), MAYBE (70-77), LOW PRIORITY (<70 or ineligible)",
  },
  fitRating: {
    type: "number",
    description: "Nuanced fit rating from 0.0 to 10.0 (e.g. 8.7)",
  },
  overallScore: {
    type: "integer",
    description: "Overall score from 0 to 100 combining Eligibility, Fit, and Freshness",
  },
  confidence: {
    type: "number",
    description: "Overall evaluation confidence between 0.0 and 1.0 (e.g. 0.91)",
  },
  scores: {
    type: "object",
    properties: {
      technical: { type: "integer", description: "Technical stack alignment (1-10)" },
      experience: { type: "integer", description: "Experience & seniority level match (1-10)" },
      roleScope: { type: "integer", description: "Role scope & archetype alignment (1-10)" },
      location: { type: "integer", description: "Location feasibility from India / remote support (1-10)" },
      domain: { type: "integer", description: "Domain & product type fit (1-10)" },
    },
    required: ["technical", "experience", "roleScope", "location", "domain"],
    additionalProperties: false,
  },
  experienceRequirement: {
    type: "object",
    properties: {
      years: { type: "integer", description: "Minimum years of experience required (0 if unspecified)" },
      required: {
        type: "boolean",
        description: "Whether this experience level is strictly required vs preferred",
      },
    },
    required: ["years", "required"],
    additionalProperties: false,
  },
  roleType: {
    type: "string",
    enum: [
      "product-engineering",
      "full-stack",
      "founding-engineer",
      "ai-applications",
      "backend",
      "frontend",
      "platform",
      "infrastructure",
      "devops",
      "ml",
      "data",
      "other",
    ],
    description: "Core engineering archetype of the role",
  },
  remoteEligibility: {
    type: "string",
    enum: [
      "Worldwide",
      "India",
      "India-and-selected-countries",
      "Europe",
      "US",
      "US-only",
      "UK-only",
      "EU-only",
      "Other-restricted",
      "Unknown",
    ],
    description: "Explicit geographic/remote hiring scope of the job",
  },
  candidateEligibility: {
    type: "object",
    properties: {
      eligible: {
        type: "boolean",
        description: "Whether the candidate located in India can legally and logistically work this position",
      },
      confidence: {
        type: "number",
        description:
          "Confidence in eligibility evaluation between 0.0 and 1.0 (e.g. 0.98 for explicit US-only or Worldwide)",
      },
      reason: {
        type: "string",
        description: "Concise reason explaining why candidate is or is not eligible to work from India",
      },
    },
    required: ["eligible", "confidence", "reason"],
    additionalProperties: false,
  },
  extractedLocation: {
    type: "string",
    description: "The true location of the job, e.g. 'Worldwide Remote', 'US Remote', 'Bangalore'",
  },
  extractedWorkMode: {
    type: "string",
    enum: ["Remote", "Hybrid", "On-site", "Unspecified"],
    description: "Extracted work mode model",
  },
  companyName: {
    type: "string",
    description:
      "Exact real company name extracted from JD or title (e.g. 'Zentact', 'Proliferate', 'GitLab') if listing company name was generic",
  },
  techStack: {
    type: "string",
    description: "Comma separated list of core technologies",
  },
  analysis: {
    type: "object",
    properties: {
      stackAlignment: { type: "string", description: "1-sentence analysis of stack overlap" },
      seniorityFit: { type: "string", description: "1-sentence analysis of seniority trajectory" },
      eligibility: { type: "string", description: "1-sentence analysis of remote eligibility from India" },
      roleAlignment: { type: "string", description: "1-sentence analysis of role alignment" },
    },
    required: ["stackAlignment", "seniorityFit", "eligibility", "roleAlignment"],
    additionalProperties: false,
  },
  greenFlags: {
    type: "array",
    items: { type: "string" },
    description: "Specific strong alignment points",
  },
  redFlags: {
    type: "array",
    items: { type: "string" },
    description: "Concerns, timezone requirements, or hard blockers",
  },
  recommendedAction: {
    type: "string",
    description: "Direct next action with clear reason, e.g. 'APPLY NOW: Strong Full-Stack & Next.js match'",
  },
};

export const EVALUATION_SCHEMA_REQUIRED = [
  "decision",
  "priorityTier",
  "fitRating",
  "overallScore",
  "confidence",
  "scores",
  "experienceRequirement",
  "roleType",
  "remoteEligibility",
  "candidateEligibility",
  "extractedLocation",
  "extractedWorkMode",
  "techStack",
  "analysis",
  "greenFlags",
  "redFlags",
  "recommendedAction",
];

/**
 * Builds the canonical user prompt for evaluating a job against candidate profile
 */
export function buildEvaluationUserPrompt(
  job: JobListing,
  candidateSummary: string
): string {
  return `Candidate Summary:
${candidateSummary}

---

Job Title: ${job.jobTitle}
Company: ${job.company}
Location Stated: ${job.location}
Work Mode: ${job.workMode || "Unspecified"}
Posted: ${job.postedAt || "Recently"}${job.ageHours !== undefined ? ` (~${job.ageHours}h ago)` : ""}
Apply Link: ${job.applyLink}

Job Description:
${job.snippetSummary}

Task: Evaluate the fit, eligibility, seniority, and role archetype based on the system instructions. Extract the true Location, Work Mode, and core tech stack from the full job description. Respond strictly in JSON.`;
}

/**
 * Formats evaluation result into a Markdown Pros & Cons summary
 */
export function formatEvaluationProsCons(evaluation: JobEvaluationResult): string {
  const candElig = evaluation.candidateEligibility || {};
  const isEligible = candElig.eligible === true ? "Yes" : candElig.eligible === false ? "No" : "Uncertain";
  const confidenceNum =
    typeof evaluation.confidence === "number"
      ? evaluation.confidence
      : typeof candElig.confidence === "number"
      ? candElig.confidence
      : undefined;
  const eligibilityReason = candElig.reason || "";

  let decision = evaluation.decision || "MAYBE";
  let priorityTier = evaluation.priorityTier;
  let overallScore =
    evaluation.overallScore ?? (evaluation.fitRating ? Math.round(evaluation.fitRating * 10) : 0);
  let fitRating =
    evaluation.fitRating ?? (overallScore > 0 ? Number((overallScore / 10).toFixed(1)) : 0);
  if (fitRating > 10) {
    fitRating = Number((fitRating / 10).toFixed(1));
  }

  const expReq = evaluation.experienceRequirement || { years: 0, required: false };

  // Strict Seniority Guard: 8+ years (Staff/Principal) is a stretch for 5+ years profile
  if (expReq.years >= 8 && priorityTier === "APPLY NOW") {
    priorityTier = "CONSIDER";
    if (overallScore > 75) overallScore = 75;
    if (fitRating > 7.5) fitRating = 7.5;
  }

  if (candElig.eligible === false) {
    decision = "SKIP";
    priorityTier = "LOW PRIORITY";
  } else if (!priorityTier) {
    if (overallScore >= 90) priorityTier = "APPLY NOW";
    else if (overallScore >= 85) priorityTier = "APPLY";
    else if (overallScore >= 78) priorityTier = "CONSIDER";
    else if (overallScore >= 70) priorityTier = "MAYBE";
    else priorityTier = "LOW PRIORITY";
  }

  const scores = evaluation.scores || { technical: 0, experience: 0, roleScope: 0, location: 0, domain: 0 };
  const roleArchetype = evaluation.roleType || "other";
  const remoteScope = evaluation.remoteEligibility || "Unknown";

  const decisionEmoji = decision === "APPLY" ? "🟢" : decision === "MAYBE" ? "🟡" : "🔴";
  const eligEmoji = candElig.eligible === true ? "✅" : candElig.eligible === false ? "🚫" : "⚠️";

  const fmtSubscore = (val: number | undefined) => {
    if (val === undefined || val === null) return "-";
    return val > 10 ? (val / 10).toFixed(1) : String(val);
  };

  let prosConsText = `${decisionEmoji} **DECISION: ${decision}** (Fit Rating: **${fitRating.toFixed(1)}/10** | Overall Score: ${overallScore}/100 | Priority: **${priorityTier}**)\n`;
  prosConsText += `*Archetype*: **${roleArchetype}** | *Remote Scope*: ${remoteScope}\n`;
  prosConsText += `*Candidate Eligible*: ${eligEmoji} ${isEligible}${
    confidenceNum !== undefined ? ` (${Math.round(confidenceNum * 100)}% confidence)` : ""
  }\n`;
  if (expReq.years !== undefined && expReq.years > 0) {
    prosConsText += `*Experience Requirement*: **${expReq.years}+ years** (${
      expReq.required ? "Strictly Required" : "Preferred"
    })\n`;
  }
  prosConsText += `*Subscores (1-10)*: Tech: ${fmtSubscore(scores.technical)} | Exp: ${fmtSubscore(scores.experience)} | Scope: ${
    fmtSubscore(scores.roleScope)
  } | Loc: ${fmtSubscore(scores.location)} | Domain: ${fmtSubscore(scores.domain)}\n\n`;

  if (eligibilityReason) {
    prosConsText += `*Eligibility Note*: ${eligibilityReason}\n\n`;
  }

  if (evaluation.analysis) {
    if (evaluation.analysis.stackAlignment) prosConsText += `*Stack*: ${evaluation.analysis.stackAlignment}\n`;
    if (evaluation.analysis.seniorityFit) prosConsText += `*Seniority*: ${evaluation.analysis.seniorityFit}\n`;
    if (evaluation.analysis.roleAlignment) prosConsText += `*Role*: ${evaluation.analysis.roleAlignment}\n\n`;
  }

  if (evaluation.greenFlags?.length) {
    prosConsText += evaluation.greenFlags.map((f: string) => `🟢 ${f}`).join("\n") + "\n";
  }
  if (evaluation.redFlags?.length) {
    prosConsText += evaluation.redFlags.map((f: string) => `🔴 ${f}`).join("\n");
  }

  return prosConsText.trim();
}
