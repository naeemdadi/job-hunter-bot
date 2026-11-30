import * as fs from "node:fs/promises";
import * as path from "node:path";
import { kbDir } from "../paths.ts";

const KB_DIRS = ["sage-n2", "herokit-builder", "insomanager", "amex-perks", "pawlyclinic", "vouchkart"];

let cachedKbIndexMap: string | null = null;

async function getKbIndexMap(): Promise<string> {
  if (cachedKbIndexMap) return cachedKbIndexMap;
  const kb = kbDir();
  let indexMap = "";
  for (const dir of KB_DIRS) {
    try {
      const indexContent = await fs.readFile(path.join(kb, dir, "index.md"), "utf-8");
      indexMap += `\n\n--- Project: ${dir} ---\n${indexContent}`;
    } catch (_) {}
  }
  cachedKbIndexMap = indexMap;
  return indexMap;
}

/**
 * Solves an open-ended application question using Atomic RAG against contributions-kb
 */
export async function solveApplicationQuestion(
  questionText: string,
  jobTitle: string,
  company: string,
  jobSnippet: string = ""
): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY || "";
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required to solve application questions using contributions-kb.");
  }

  const kbIndexes = await getKbIndexMap();

  // Step 1: Select 1-2 most relevant atoms
  const retrievalUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent?key=${apiKey}`;
  const retrievalPayload = {
    systemInstruction: {
      parts: [
        {
          text: `You are an engineering Knowledge Base retrieval system. Given an application question and job context, select the 1 or 2 most relevant atom file paths from the KB Index map (e.g. "amex-perks/01-crypto-signature-drift.md" or "sage-n2/03-bullmq-backpressure.md"). Respond strictly in JSON: { "files": ["project/file.md"] }`,
        },
      ],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Job: ${jobTitle} @ ${company}\nQuestion: "${questionText}"\n\nKB Index Map:\n${kbIndexes}`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.1,
      responseMimeType: "application/json",
    },
  };

  const retRes = await fetch(retrievalUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(retrievalPayload),
  });

  if (!retRes.ok) {
    const errText = await retRes.text();
    throw new Error(`Failed to retrieve matching KB atoms: ${retRes.status} ${errText}`);
  }

  let selectedFiles: string[] = [];
  const data = await retRes.json();
  const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
  if (rawText) {
    try {
      const parsed = JSON.parse(rawText);
      selectedFiles = parsed.files || [];
    } catch (_) {}
  }

  // Step 2: Load atom content
  let atomsContext = "";
  for (const file of selectedFiles.slice(0, 2)) {
    try {
      const fullPath = path.join(kbDir(), file);
      const content = await fs.readFile(fullPath, "utf-8");
      atomsContext += `\n\n--- Source: ${file} ---\n${content.slice(0, 3000)}`;
    } catch (_) {}
  }

  if (!atomsContext) {
    throw new Error(`No matching KB atoms found in ${kbDir()} for question: "${questionText}"`);
  }

  // Step 3: Generate grounded, engineer-to-engineer answer
  const answerUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent?key=${apiKey}`;
  const answerPayload = {
    systemInstruction: {
      parts: [
        {
          text: `You are a Senior Full Stack Engineer (Naeem Dadi) answering a job application question.
Rules:
1. Zero Corporate / AI Fluff: Banned words: thrilled, passionate, excited, synergy, spearheaded, cutting-edge.
2. Tone: Direct, grounded, casual-yet-professional, concise (2 to 4 sentences maximum).
3. Grounding: Cite real systems, real trade-offs, and metrics from the provided past project write-ups.
4. Anonymize client names if applicable (e.g. "a major fintech enterprise" or "a global telehealth platform").`,
        },
      ],
    },
    contents: [
      {
        role: "user",
        parts: [
          {
            text: `Company: ${company}\nRole: ${jobTitle}\nQuestion to answer:\n"${questionText}"\n\nVerified Engineering Background (KB Atoms):\n${atomsContext}\n\nWrite a crisp, direct 2-4 sentence response:`,
          },
        ],
      },
    ],
    generationConfig: {
      temperature: 0.2,
    },
  };

  const ansRes = await fetch(answerUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(answerPayload),
  });

  if (!ansRes.ok) {
    const errText = await ansRes.text();
    throw new Error(`Failed to generate answer from KB atoms: ${ansRes.status} ${errText}`);
  }

  const ansData = await ansRes.json();
  const answer = ansData.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
  if (!answer) {
    throw new Error("Gemini returned an empty response for the application question.");
  }

  return answer;
}
