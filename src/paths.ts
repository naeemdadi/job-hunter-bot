import * as path from "node:path";
import process from "node:process";

// Load .env here because this module can be imported before an entry script loads it.
if (typeof process.loadEnvFile === "function") {
  try {
    process.loadEnvFile();
  } catch (_) {}
}

export const APPLICATIONS_DIR = path.resolve(process.cwd(), "applications");
export const CANDIDATE_PROFILE_PATH = path.resolve(process.cwd(), "candidate_profile.json");
export const CANDIDATE_SUMMARY_PATH = path.resolve(process.cwd(), "candidate_summary.md");
export const TECTONIC_BIN = process.env.TECTONIC_BIN || "tectonic";

// Throws on use rather than import so features that don't need the path keep working.
function requireEnvPath(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not set. Add it to .env (see .env.example).`);
  }
  return path.resolve(value);
}

export const kbDir = () => requireEnvPath("CONTRIBUTIONS_KB_DIR");
export const baseResumeTexPath = () => requireEnvPath("BASE_RESUME_TEX_PATH");
export const baseResumePdfPath = () => requireEnvPath("BASE_RESUME_PDF_PATH");
