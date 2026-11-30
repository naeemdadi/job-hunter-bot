import { jobDb } from "../src/database.ts";

function main() {
  const db = (jobDb as any).db;
  const res = db.prepare(`
    UPDATE jobs
    SET overall_score = 20, fit_rating = 2.0
    WHERE decision = 'SKIP' OR candidate_eligible = 'No' OR priority_tier = 'LOW PRIORITY'
  `).run();

  console.log(`Synchronized ${res.changes} ineligible/skipped jobs to score <= 20.`);

  const stats = jobDb.getStats();
  console.log("\n--- Updated Live Stats ---");
  console.log(stats);
}

main();
