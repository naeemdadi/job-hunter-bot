import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import process from "node:process";
import { type JobEvaluationResult, formatEvaluationProsCons } from "./evaluation_types.ts";

export interface JobRecord {
  id?: number;
  jobTitle: string;
  company: string;
  location: string;
  workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified";
  applyLink: string;
  recruiterEmail?: string;
  recruiterLinkedIn?: string;
  sourcePortal: string;
  dateScraped: string;
  snippetSummary: string;
  postedAt?: string;
  ageHours?: number;
  freshnessScore?: number;
  preFilterBucket?: string;
  locationEligibility?: string;
  gptStatus?: "Pending" | "Completed" | "Skipped";
  decision?: "APPLY" | "MAYBE" | "SKIP";
  priorityTier?: "APPLY NOW" | "APPLY" | "CONSIDER" | "MAYBE" | "LOW PRIORITY";
  fitRating?: number;
  overallScore?: number;
  technicalScore?: number;
  roleArchetype?: string;
  remoteScope?: string;
  candidateEligible?: string;
  eligibilityConfidence?: number;
  eligibilityReason?: string;
  prosCons?: string;
  recommendedAction?: string;
  techStack?: string;
  applicationStatus?: "TO_APPLY" | "APPLIED" | "INTERVIEWING" | "REJECTED" | "ARCHIVED";
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export class JobDatabase {
  private db: DatabaseSync;
  private dbPath: string;

  constructor(dbPath?: string) {
    const dataDir = path.resolve(process.cwd(), "data");
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    this.dbPath = dbPath || path.join(dataDir, "jobs.sqlite");
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.initTables();
  }

  private initTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_title TEXT NOT NULL,
        company TEXT NOT NULL,
        location TEXT,
        work_mode TEXT,
        apply_link TEXT UNIQUE NOT NULL,
        recruiter_email TEXT,
        recruiter_linkedin TEXT,
        source_portal TEXT,
        date_scraped TEXT,
        snippet_summary TEXT,
        posted_at TEXT,
        age_hours REAL,
        freshness_score INTEGER DEFAULT 0,
        pre_filter_bucket TEXT,
        location_eligibility TEXT,
        gpt_status TEXT DEFAULT 'Pending',
        decision TEXT,
        priority_tier TEXT,
        fit_rating REAL,
        overall_score INTEGER,
        technical_score INTEGER,
        role_archetype TEXT,
        remote_scope TEXT,
        candidate_eligible TEXT,
        eligibility_confidence REAL,
        eligibility_reason TEXT,
        pros_cons TEXT,
        recommended_action TEXT,
        tech_stack TEXT,
        application_status TEXT DEFAULT 'TO_APPLY',
        notes TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP
      );

      CREATE TABLE IF NOT EXISTS application_ledger (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        job_id INTEGER NOT NULL,
        company TEXT NOT NULL,
        job_title TEXT NOT NULL,
        apply_url TEXT NOT NULL,
        portal TEXT,
        fields_filled INTEGER DEFAULT 0,
        questions_answered INTEGER DEFAULT 0,
        submission_mode TEXT DEFAULT 'manual_review',
        outcome TEXT DEFAULT 'applied',
        outcome_notes TEXT,
        applied_at TEXT DEFAULT CURRENT_TIMESTAMP,
        updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (job_id) REFERENCES jobs(id)
      );

      CREATE INDEX IF NOT EXISTS idx_jobs_apply_link ON jobs (apply_link);
      CREATE INDEX IF NOT EXISTS idx_jobs_decision ON jobs (decision);
      CREATE INDEX IF NOT EXISTS idx_jobs_priority_tier ON jobs (priority_tier);
      CREATE INDEX IF NOT EXISTS idx_jobs_gpt_status ON jobs (gpt_status);
      CREATE INDEX IF NOT EXISTS idx_jobs_overall_score ON jobs (overall_score DESC);
      CREATE INDEX IF NOT EXISTS idx_jobs_freshness_score ON jobs (freshness_score DESC);
      CREATE INDEX IF NOT EXISTS idx_jobs_application_status ON jobs (application_status);
      CREATE INDEX IF NOT EXISTS idx_jobs_created_at ON jobs (created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_ledger_job_id ON application_ledger (job_id);
      CREATE INDEX IF NOT EXISTS idx_ledger_outcome ON application_ledger (outcome);
    `);
  }

  /**
   * Returns a Set of all previously discovered apply links for instant deduplication ($0 cost)
   */
  getAllApplyLinks(): Set<string> {
    const stmt = this.db.prepare("SELECT apply_link FROM jobs");
    const rows = stmt.all() as { apply_link: string }[];
    const set = new Set<string>();
    for (const r of rows) {
      if (r.apply_link) set.add(r.apply_link);
    }
    return set;
  }

  /**
   * Batch inserts jobs, ignoring duplicate URLs
   */
  insertJobs(jobs: JobRecord[]): { inserted: JobRecord[]; skipped: number } {
    const insertStmt = this.db.prepare(`
      INSERT OR IGNORE INTO jobs (
        job_title, company, location, work_mode, apply_link, recruiter_email,
        recruiter_linkedin, source_portal, date_scraped, snippet_summary,
        posted_at, age_hours, freshness_score, pre_filter_bucket, location_eligibility,
        gpt_status, decision, priority_tier, fit_rating, overall_score, technical_score,
        role_archetype, remote_scope, candidate_eligible, eligibility_confidence,
        eligibility_reason, pros_cons, recommended_action, tech_stack, application_status, notes
      ) VALUES (
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?
      )
    `);

    const inserted: JobRecord[] = [];
    let skipped = 0;

    for (const job of jobs) {
      try {
        const result = insertStmt.run(
          job.jobTitle,
          job.company,
          job.location || "",
          job.workMode || "Unspecified",
          job.applyLink,
          job.recruiterEmail || "",
          job.recruiterLinkedIn || "",
          job.sourcePortal || "",
          job.dateScraped || new Date().toISOString().split("T")[0],
          job.snippetSummary || "",
          job.postedAt || "",
          job.ageHours ?? null,
          job.freshnessScore ?? 0,
          job.preFilterBucket || "",
          job.locationEligibility || "",
          job.gptStatus || "Pending",
          job.decision || null,
          job.priorityTier || null,
          job.fitRating ?? null,
          job.overallScore ?? null,
          job.technicalScore ?? null,
          job.roleArchetype || null,
          job.remoteScope || null,
          job.candidateEligible || null,
          job.eligibilityConfidence ?? null,
          job.eligibilityReason || null,
          job.prosCons || null,
          job.recommendedAction || null,
          job.techStack || null,
          job.applicationStatus || "TO_APPLY",
          job.notes || null
        );

        if (result.changes > 0) {
          inserted.push({ ...job, id: Number(result.lastInsertRowid) });
        } else {
          skipped++;
        }
      } catch (err) {
        console.warn(`Error inserting job "${job.jobTitle}":`, err);
        skipped++;
      }
    }

    return { inserted, skipped };
  }

  /**
   * Fetches jobs with GPT status 'Pending' sorted by Bucket A first, then freshness score
   */
  getPendingJobs(limit?: number): JobRecord[] {
    const query = `
      SELECT * FROM jobs 
      WHERE gpt_status = 'Pending'
      ORDER BY 
        CASE WHEN pre_filter_bucket LIKE '%Bucket A%' THEN 1 ELSE 0 END DESC,
        freshness_score DESC
      ${limit ? `LIMIT ${limit}` : ""}
    `;
    const rows = this.db.prepare(query).all() as any[];
    return rows.map(this.mapRowToJobRecord);
  }

  /**
   * Updates a job record with AI evaluation results
   */
  updateJobEvaluation(id: number, evaluation: JobEvaluationResult): void {
    const candElig = evaluation.candidateEligibility || ({} as any);
    const isEligible = candElig.eligible === true ? "Yes" : candElig.eligible === false ? "No" : "Uncertain";
    const confidenceNum =
      typeof evaluation.confidence === "number"
        ? evaluation.confidence
        : typeof candElig.confidence === "number"
        ? candElig.confidence
        : null;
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
    if (expReq.years >= 8 && priorityTier === "APPLY NOW") {
      priorityTier = "CONSIDER";
      if (overallScore > 75) overallScore = 75;
      if (fitRating > 7.5) fitRating = 7.5;
    }

    if (candElig.eligible === false || decision === "SKIP") {
      decision = "SKIP";
      priorityTier = "LOW PRIORITY";
      overallScore = Math.min(overallScore, 20);
      fitRating = Math.min(fitRating, 2.0);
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
    const prosConsText = formatEvaluationProsCons(evaluation);

    const stmt = this.db.prepare(`
      UPDATE jobs SET
        gpt_status = 'Completed',
        decision = ?,
        priority_tier = ?,
        fit_rating = ?,
        overall_score = ?,
        technical_score = ?,
        role_archetype = ?,
        remote_scope = ?,
        candidate_eligible = ?,
        eligibility_confidence = ?,
        eligibility_reason = ?,
        company = CASE 
          WHEN ? IS NOT NULL AND (company IN ('Company', 'Jobs', 'Remote', 'Posts', 'Web Aggregator', '') OR company IS NULL) 
          THEN ? 
          ELSE company 
        END,
        location = COALESCE(?, location),
        work_mode = COALESCE(?, work_mode),
        pros_cons = ?,
        recommended_action = ?,
        tech_stack = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);

    stmt.run(
      decision,
      priorityTier,
      fitRating,
      overallScore,
      scores.technical !== undefined ? scores.technical * 10 : null,
      roleArchetype,
      remoteScope,
      isEligible,
      confidenceNum,
      eligibilityReason || null,
      evaluation.companyName || null,
      evaluation.companyName || null,
      evaluation.extractedLocation || null,
      evaluation.extractedWorkMode || null,
      prosConsText,
      evaluation.recommendedAction || `${decision}: ${overallScore}/100`,
      evaluation.techStack || null,
      id
    );
  }

  /**
   * Updates snippet_summary with full JD content
   */
  updateJobSnippet(id: number, snippetSummary: string): void {
    const stmt = this.db.prepare(`
      UPDATE jobs SET
        snippet_summary = ?,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    stmt.run(snippetSummary, id);
  }

  /**
   * Updates the application workflow status for a job (e.g. TO_APPLY -> APPLIED)
   */
  updateApplicationStatus(id: number, status: string, notes?: string): void {
    const stmt = this.db.prepare(`
      UPDATE jobs SET
        application_status = ?,
        notes = COALESCE(?, notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `);
    stmt.run(status, notes || null, id);
  }

  /**
   * Fetches a single job record directly by its ID
   */
  getJobById(id: number): JobRecord | null {
    const stmt = this.db.prepare("SELECT * FROM jobs WHERE id = ?");
    const row = stmt.get(id) as any;
    return row ? this.mapRowToJobRecord(row) : null;
  }

  /**
   * Query jobs with flexible filtering, sorting, and pagination
   */
  getJobs(options: {
    decision?: string;
    priorityTier?: string;
    applicationStatus?: string;
    roleArchetype?: string;
    search?: string;
    limit?: number;
    offset?: number;
    sortBy?: "overall_score" | "freshness_score" | "created_at";
    sortOrder?: "ASC" | "DESC";
  } = {}): { jobs: JobRecord[]; total: number } {
    const conditions: string[] = [];
    const params: any[] = [];

    if (options.decision && options.decision !== "ALL") {
      conditions.push("decision = ?");
      params.push(options.decision);
    }
    if (options.priorityTier && options.priorityTier !== "ALL") {
      conditions.push("priority_tier = ?");
      params.push(options.priorityTier);
    }
    if (options.applicationStatus === "ACTIVE") {
      conditions.push("application_status NOT IN ('NOT_FIT', 'ARCHIVED', 'APPLIED')");
    } else if (options.applicationStatus && options.applicationStatus !== "ALL") {
      conditions.push("application_status = ?");
      params.push(options.applicationStatus);
    }
    if (options.roleArchetype && options.roleArchetype !== "ALL") {
      conditions.push("role_archetype = ?");
      params.push(options.roleArchetype);
    }
    if (options.search) {
      conditions.push("(job_title LIKE ? OR company LIKE ? OR tech_stack LIKE ? OR snippet_summary LIKE ?)");
      const term = `%${options.search}%`;
      params.push(term, term, term, term);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const sortBy = options.sortBy || "overall_score";
    const sortOrder = options.sortOrder || "DESC";
    const limit = options.limit || 50;
    const offset = options.offset || 0;

    const countStmt = this.db.prepare(`SELECT COUNT(*) as cnt FROM jobs ${whereClause}`);
    const countResult = countStmt.get(...params) as { cnt: number };
    const total = countResult ? countResult.cnt : 0;

    const query = `
      SELECT * FROM jobs 
      ${whereClause}
      ORDER BY 
        CASE 
          WHEN priority_tier = 'APPLY NOW' THEN 1
          WHEN priority_tier = 'APPLY' THEN 2
          WHEN priority_tier = 'CONSIDER' THEN 3
          WHEN priority_tier = 'MAYBE' THEN 4
          ELSE 5
        END,
        overall_score DESC,
        freshness_score DESC,
        id DESC
      LIMIT ? OFFSET ?
    `;

    const rows = this.db.prepare(query).all(...params, limit, offset) as any[];
    return {
      jobs: rows.map(this.mapRowToJobRecord),
      total,
    };
  }

  /**
   * Records a verified application submission into the durable application_ledger
   */
  recordApplicationLedger(entry: {
    jobId: number;
    company: string;
    jobTitle: string;
    applyUrl: string;
    portal?: string;
    fieldsFilled?: number;
    questionsAnswered?: number;
    submissionMode?: string;
    outcome?: string;
    outcomeNotes?: string;
  }): void {
    const stmt = this.db.prepare(`
      INSERT INTO application_ledger (
        job_id, company, job_title, apply_url, portal,
        fields_filled, questions_answered, submission_mode, outcome, outcome_notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run(
      entry.jobId,
      entry.company,
      entry.jobTitle,
      entry.applyUrl,
      entry.portal || "generic",
      entry.fieldsFilled || 0,
      entry.questionsAnswered || 0,
      entry.submissionMode || "manual_review",
      entry.outcome || "applied",
      entry.outcomeNotes || null
    );
  }

  /**
   * Updates application outcome in both jobs and application_ledger
   */
  updateOutcome(jobId: number, outcome: "APPLIED" | "INTERVIEWING" | "OFFER" | "REJECTED" | "GHOSTED" | "NOT_FIT", notes?: string): void {
    this.updateApplicationStatus(jobId, outcome, notes);
    const stmt = this.db.prepare(`
      UPDATE application_ledger SET
        outcome = ?,
        outcome_notes = COALESCE(?, outcome_notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE job_id = ?
    `);
    stmt.run(outcome.toLowerCase(), notes || null, jobId);
  }

  /**
   * Returns aggregate counts for dashboard widgets
   */
  getStats(): {
    total: number;
    applyNow: number;
    apply: number;
    consider: number;
    maybe: number;
    skip: number;
    applied: number;
    interviewing: number;
    offers: number;
    rejected: number;
    ghosted: number;
    notFit: number;
    pending: number;
  } {
    const total = (this.db.prepare("SELECT COUNT(*) as c FROM jobs").get() as any)?.c || 0;
    const applyNow = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE priority_tier = 'APPLY NOW' AND application_status NOT IN ('NOT_FIT', 'ARCHIVED', 'REJECTED', 'APPLIED', 'INTERVIEWING', 'OFFER')").get() as any)?.c || 0;
    const apply = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE priority_tier = 'APPLY' AND application_status NOT IN ('NOT_FIT', 'ARCHIVED', 'REJECTED', 'APPLIED', 'INTERVIEWING', 'OFFER')").get() as any)?.c || 0;
    const consider = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE priority_tier = 'CONSIDER' AND application_status NOT IN ('NOT_FIT', 'ARCHIVED', 'REJECTED', 'APPLIED', 'INTERVIEWING', 'OFFER')").get() as any)?.c || 0;
    const maybe = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE decision = 'MAYBE' AND application_status NOT IN ('NOT_FIT', 'ARCHIVED', 'REJECTED', 'APPLIED', 'INTERVIEWING', 'OFFER')").get() as any)?.c || 0;
    const skip = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE decision = 'SKIP' OR application_status IN ('NOT_FIT', 'REJECTED')").get() as any)?.c || 0;
    const applied = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'APPLIED'").get() as any)?.c || 0;
    const interviewing = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'INTERVIEWING'").get() as any)?.c || 0;
    const offers = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'OFFER'").get() as any)?.c || 0;
    const rejected = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'REJECTED'").get() as any)?.c || 0;
    const ghosted = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'GHOSTED'").get() as any)?.c || 0;
    const notFit = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE application_status = 'NOT_FIT'").get() as any)?.c || 0;
    const pending = (this.db.prepare("SELECT COUNT(*) as c FROM jobs WHERE gpt_status = 'Pending'").get() as any)?.c || 0;

    return { total, applyNow, apply, consider, maybe, skip, applied, interviewing, offers, rejected, ghosted, notFit, pending };
  }

  private mapRowToJobRecord(row: any): JobRecord {
    return {
      id: row.id,
      jobTitle: row.job_title,
      company: row.company,
      location: row.location,
      workMode: row.work_mode,
      applyLink: row.apply_link,
      recruiterEmail: row.recruiter_email,
      recruiterLinkedIn: row.recruiter_linkedin,
      sourcePortal: row.source_portal,
      dateScraped: row.date_scraped,
      snippetSummary: row.snippet_summary,
      postedAt: row.posted_at,
      ageHours: row.age_hours,
      freshnessScore: row.freshness_score,
      preFilterBucket: row.pre_filter_bucket,
      locationEligibility: row.location_eligibility,
      gptStatus: row.gpt_status,
      decision: row.decision,
      priorityTier: row.priority_tier,
      fitRating: row.fit_rating,
      overallScore: row.overall_score,
      technicalScore: row.technical_score,
      roleArchetype: row.role_archetype,
      remoteScope: row.remote_scope,
      candidateEligible: row.candidate_eligible,
      eligibilityConfidence: row.eligibility_confidence,
      eligibilityReason: row.eligibility_reason,
      prosCons: row.pros_cons,
      recommendedAction: row.recommended_action,
      techStack: row.tech_stack,
      applicationStatus: row.application_status,
      notes: row.notes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

// Global singleton instance
export const jobDb = new JobDatabase();
