import { callAntigravityAgent } from "./antigravity_client.ts";

export interface CompanyIntel {
  companyName: string;
  websiteUrl?: string;
  summary: string;
  coreProduct: string;
  techFocus: string[];
  foundersOrLeadership: string[];
  keyChallenges: string;
}

/**
 * Researches company product, tech focus, and vision using Antigravity Agent
 */
export async function researchCompanyIntel(companyName: string, jobSnippet: string = ""): Promise<CompanyIntel> {
  const systemPrompt = `You are an expert Company Intelligence Agent. Extract deep product, architectural, and leadership details. Output strictly valid JSON.`;
  const userPrompt = `
Analyze this company and job context to extract deep business, product, and leadership intelligence for an engineering job application.
Company: "${companyName}"
Job Context:
${jobSnippet.slice(0, 3000)}

Respond strictly in JSON format with this exact schema:
{
  "companyName": "${companyName}",
  "websiteUrl": "string or empty",
  "summary": "2-3 sentences explaining what the company builds and who their target users are",
  "coreProduct": "Clear 1-line description of the main product",
  "techFocus": ["Array", "of", "core", "technologies"],
  "foundersOrLeadership": ["Names if known or empty"],
  "keyChallenges": "1-2 sentences on the architectural or engineering pain points they are solving"
}
`;

  try {
    const res = await callAntigravityAgent(systemPrompt, userPrompt);
    let cleaned = res.output.replace(/```json/gi, "").replace(/```/g, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (match) cleaned = match[0];
    return JSON.parse(cleaned);
  } catch (err) {
    console.warn(`Could not fetch company intel for ${companyName}:`, err);
  }

  return {
    companyName,
    summary: `${companyName} builds modern software products.`,
    coreProduct: "Cloud & Web Applications",
    techFocus: ["TypeScript", "Full Stack", "APIs"],
    foundersOrLeadership: [],
    keyChallenges: "High reliability, clean architecture, and rapid product iteration.",
  };
}
