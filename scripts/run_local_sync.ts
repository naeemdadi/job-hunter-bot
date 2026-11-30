import process from "node:process";
import { runJobSync, type RunJobSyncOptions } from "../src/scraper.ts";

/**
 * Local CLI Script Runner
 * 
 * Usage:
 *   npx tsx scripts/run_local_sync.ts
 *   npx tsx scripts/run_local_sync.ts --skip-gpt
 *   npx tsx scripts/run_local_sync.ts --limit-gpt 10
 */

function parseArgs(): RunJobSyncOptions {
  const args = process.argv.slice(2);
  const options: RunJobSyncOptions = {};

  if (args.includes("--help") || args.includes("-h")) {
    console.log(`
Usage: npx tsx scripts/run_local_sync.ts [options]

Options:
  --eval-only, --screen-only Skip web scraping; evaluate already stored pending jobs in SQLite
  --skip-gpt, --no-gpt       Skip AI evaluation (jobs saved to SQLite with "Pending" status)
  --limit-gpt <number>       Limit AI evaluation to the top N plausible jobs
  -h, --help                 Show this help message
    `);
    process.exit(0);
  }

  if (args.includes("--eval-only") || args.includes("--screen-only")) {
    options.evalOnly = true;
  }
  if (args.includes("--skip-gpt") || args.includes("--no-gpt")) {
    options.skipGpt = true;
  }

  const limitIndex = args.findIndex((a) => a === "--limit-gpt" || a === "--gpt-limit");
  if (limitIndex !== -1 && args[limitIndex + 1]) {
    const parsedLimit = parseInt(args[limitIndex + 1], 10);
    if (!isNaN(parsedLimit) && parsedLimit > 0) {
      options.gptBatchLimit = parsedLimit;
    }
  }

  return options;
}

async function main() {
  console.log("==================================================");
  console.log(" 🚀 Job Hunter AI: 24h Discovery & Screening");
  console.log(" 💾 Primary Database: data/jobs.sqlite (Unlimited)");
  console.log("==================================================");

  try {
    if (typeof process.loadEnvFile === "function") {
      try { process.loadEnvFile(); } catch (e) {}
    }

    const options = parseArgs();
    if (options.evalOnly) {
      console.log(`⚡ Mode: Screening Already Stored Pending Jobs in SQLite (Limit: ${options.gptBatchLimit || "All"})`);
    } else if (options.skipGpt) {
      console.log("⚡ Mode: Discovery & SQLite Ingestion Only (AI Screening Skipped)");
    } else if (options.gptBatchLimit) {
      console.log(`⚡ Mode: Full Discovery + Gemini Screening (Capped at ${options.gptBatchLimit} jobs)`);
    } else {
      console.log("⚡ Mode: Full Discovery + Real-Time Gemini Screening");
    }

    const result = await runJobSync(options);
    console.log("\n==================================================");
    console.log(" ✅ Sync Complete!");
    console.log(` 📊 Total 24h Jobs Scraped: ${result.totalFound}`);
    console.log(` 💾 New Jobs Inserted to SQLite: ${result.insertedCount}`);
    console.log(` 🧠 Jobs Evaluated with Gemini: ${result.evaluatedCount}`);
    console.log(" 🌐 View in Dashboard: npx tsx scripts/start_dashboard.ts");
    console.log("==================================================");
    process.exit(0);
  } catch (err: any) {
    console.error("\n❌ Execution Failed:", err.message || err);
    process.exit(1);
  }
}

main();
