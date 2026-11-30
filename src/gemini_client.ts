import type { JobListing } from "./job_types.ts";
import { GPT_EVALUATION_CONFIG } from "./config.ts";
import {
  type JobEvaluationResult,
  EVALUATION_SCHEMA_PROPERTIES,
  EVALUATION_SCHEMA_REQUIRED,
  buildEvaluationUserPrompt,
} from "./evaluation_types.ts";

export type { JobEvaluationResult };

/**
 * Converts canonical JSON schema properties into Gemini responseSchema format
 */
function buildGeminiSchema() {
  function convertType(prop: any): any {
    if (prop.type === "object") {
      const convertedProps: Record<string, any> = {};
      for (const [key, val] of Object.entries(prop.properties || {})) {
        convertedProps[key] = convertType(val);
      }
      return {
        type: "OBJECT",
        properties: convertedProps,
        ...(prop.required ? { required: prop.required } : {}),
      };
    }
    if (prop.type === "array") {
      return {
        type: "ARRAY",
        items: convertType(prop.items),
      };
    }
    if (prop.type === "string") {
      const result: any = { type: "STRING" };
      if (prop.enum) result.enum = prop.enum;
      return result;
    }
    if (prop.type === "number") return { type: "NUMBER" };
    if (prop.type === "integer") return { type: "INTEGER" };
    if (prop.type === "boolean") return { type: "BOOLEAN" };
    return { type: "STRING" };
  }

  const rootProps: Record<string, any> = {};
  for (const [key, val] of Object.entries(EVALUATION_SCHEMA_PROPERTIES)) {
    rootProps[key] = convertType(val);
  }

  return {
    type: "OBJECT",
    properties: rootProps,
    required: EVALUATION_SCHEMA_REQUIRED,
  };
}

const GEMINI_RESPONSE_SCHEMA = buildGeminiSchema();

export class GeminiDailyQuotaExhaustedError extends Error {
  constructor(message: string = "Gemini daily request quota (500 RPD) has been exhausted.") {
    super(message);
    this.name = "GeminiDailyQuotaExhaustedError";
  }
}

/**
 * Gemini Client for Real-Time Job Fit Evaluation
 * Defaults to `gemini-3.5-flash-lite` (500 RPD Free Quota, 15 RPM).
 */
export class GeminiEvaluator {
  private apiKey: string;
  private model: string;

  constructor(apiKey: string, model: string = "gemini-3.5-flash-lite") {
    this.apiKey = apiKey;
    this.model = model;
  }

  /**
   * Evaluates a single job listing against candidate profile with automatic 429 retry backoff
   */
  async evaluateJob(
    job: JobListing & { id?: string | number },
    candidateSummary: string,
    retryCount: number = 0
  ): Promise<JobEvaluationResult | null> {
    // If snippet is short (< 500 chars), automatically fetch the complete full JD from URL
    if ((!job.snippetSummary || job.snippetSummary.length < 500) && job.applyLink) {
      try {
        const { fetchFullJobDescription } = await import("./job_page_fetcher.ts");
        const fullJd = await fetchFullJobDescription(
          job.applyLink,
          job.snippetSummary || "",
          process.env.FIRECRAWL_API_KEY || ""
        );
        if (fullJd && fullJd.length > (job.snippetSummary?.length || 0) + 100) {
          job.snippetSummary = fullJd;
          if (job.id) {
            const { jobDb } = await import("./database.ts");
            jobDb.updateJobSnippet(Number(job.id), fullJd);
          }
        }
      } catch (_) {}
    }

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${this.model}:generateContent?key=${this.apiKey}`;
    const userPrompt = buildEvaluationUserPrompt(job, candidateSummary);
    const systemPrompt = GPT_EVALUATION_CONFIG.systemPrompt;

    const payload = {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: "application/json",
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      },
    };

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      if (res.status === 429) {
        let errData: any = null;
        let isDailyLimit = false;
        try {
          errData = await res.json();
          const errString = JSON.stringify(errData).toLowerCase();
          // Detect daily limit vs per-minute RPM limit
          if (
            errString.includes("per day") ||
            errString.includes("per_day") ||
            errString.includes("perday") ||
            errString.includes("daily") ||
            errString.includes("limit 'requests per day'") ||
            errString.includes("generaterequestsperday") ||
            errString.includes("free_tier_requests_per_day")
          ) {
            isDailyLimit = true;
          }
        } catch (_) {}

        if (isDailyLimit) {
          console.error(`\n🚨 [Gemini API] DAILY QUOTA EXHAUSTED (500 RPD). Halting execution immediately.`);
          throw new GeminiDailyQuotaExhaustedError(
            `Gemini daily quota limit reached: ${errData?.error?.message || "Daily quota exceeded"}`
          );
        }

        if (retryCount >= 5) {
          console.warn(`Max 429 retries exceeded for: ${job.jobTitle}`);
          return null;
        }

        let waitSeconds = 45;
        try {
          const retryDelayStr = errData?.error?.details?.find((d: any) => d["@type"]?.includes("RetryInfo"))?.retryDelay;
          if (retryDelayStr) {
            const parsed = parseInt(retryDelayStr.replace("s", ""), 10);
            if (!isNaN(parsed) && parsed > 0) waitSeconds = parsed + 2;
          }
        } catch (_) {}

        console.log(`  ⏳ 15 RPM rate limit reached. Pausing for ${waitSeconds}s before retrying chunk...`);
        await new Promise((r) => setTimeout(r, waitSeconds * 1000));
        return this.evaluateJob(job, candidateSummary, retryCount + 1);
      }

      if (!res.ok) {
        const errText = await res.text();
        if (
          res.status === 403 ||
          errText.toLowerCase().includes("quota") ||
          errText.toLowerCase().includes("resource_exhausted")
        ) {
          if (errText.toLowerCase().includes("day") || errText.toLowerCase().includes("daily")) {
            console.error(`\n🚨 [Gemini API] Daily quota reached (${res.status}). Halting execution.`);
            throw new GeminiDailyQuotaExhaustedError(errText);
          }
        }
        console.warn(`Gemini evaluation error (${res.status}) for ${job.jobTitle}:`, errText.slice(0, 200));
        return null;
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) return null;

      const parsed: JobEvaluationResult = JSON.parse(rawText);
      return parsed;
    } catch (err: any) {
      if (err instanceof GeminiDailyQuotaExhaustedError || err?.name === "GeminiDailyQuotaExhaustedError") {
        throw err;
      }
      console.error(`Gemini call failed for ${job.jobTitle}:`, err);
      return null;
    }
  }

  /**
   * Evaluates multiple jobs concurrently while strictly respecting 15 RPM rate limit
   * Rate: 2 concurrent requests with an 8.5-second cooldown between batches (~14 RPM).
   */
  async evaluateBatchConcurrent(
    jobs: (JobListing & { id?: string | number })[],
    candidateSummary: string,
    concurrency: number = 2,
    onProgress?: (job: JobListing & { id?: string | number }, evalResult: JobEvaluationResult) => void
  ): Promise<Map<string, JobEvaluationResult>> {
    const results = new Map<string, JobEvaluationResult>();
    const total = jobs.length;

    console.log(`Starting rate-paced Gemini (${this.model}) evaluation for ${total} jobs (15 RPM compliant)...`);

    for (let i = 0; i < total; i += concurrency) {
      const chunk = jobs.slice(i, i + concurrency);
      await Promise.all(
        chunk.map(async (job, idx) => {
          const jobIdx = i + idx + 1;
          const evaluation = await this.evaluateJob(job, candidateSummary);
          if (evaluation) {
            const key = String(job.id || job.applyLink);
            results.set(key, evaluation);
            if (onProgress) {
              onProgress(job, evaluation);
            }
            const decisionEmoji = evaluation.decision === "APPLY" ? "🟢" : evaluation.decision === "MAYBE" ? "🟡" : "🔴";
            const fitScore = evaluation.fitRating > 10 ? (evaluation.fitRating / 10).toFixed(1) : evaluation.fitRating;
            console.log(`  [${jobIdx}/${total}] ${decisionEmoji} ${job.company.slice(0, 20)} - ${job.jobTitle.slice(0, 30)}: ${evaluation.priorityTier} (Fit: ${fitScore}/10 | Overall: ${evaluation.overallScore}/100)`);
          }
        })
      );

      // Cooldown delay between chunks to stay strictly under 15 requests per minute
      if (i + concurrency < total) {
        await new Promise((r) => setTimeout(r, 8200));
      }
    }

    return results;
  }
}
