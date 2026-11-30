import { runAutoApply } from "../src/auto_apply/runner.ts";

async function main() {
  const args = process.argv.slice(2);
  const jobId = Number(args[0]);

  if (!jobId) {
    console.error("Usage: npx tsx scripts/auto_apply_job.ts <jobId>");
    process.exit(1);
  }

  try {
    const result = await runAutoApply(jobId, { headless: false, autoSubmit: false });
    console.log("\nApplication Form Ready:", result);
  } catch (err: any) {
    console.error("Failed to auto-apply:", err.message);
    process.exit(1);
  }
}

main();
