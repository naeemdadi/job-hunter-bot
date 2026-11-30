import { generateApplicationDossier } from "../src/agent/dossier_generator.ts";

async function main() {
  const jobId = Number(process.argv[2]) || 3616;
  console.log(`Starting dossier generation for job ${jobId}...`);
  const dossier = await generateApplicationDossier(jobId, { forceRefresh: true });
  console.log("\n==================================================");
  console.log("SELECTED ATOMS:", dossier.selectedAtoms);
  console.log("\nCOVER LETTER:\n", dossier.coverLetter);
  console.log("\nSOLVED QUESTIONS:\n", JSON.stringify(dossier.solvedQuestions, null, 2));
  console.log("==================================================\n");
}

main().catch(console.error);
