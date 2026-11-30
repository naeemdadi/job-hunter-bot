/**
 * Full Job Description Fetcher
 * 
 * Fetches the complete, raw Job Description text from job postings
 * before hard-gate filtering and GPT evaluation.
 * 
 * Strategies:
 * 1. Direct ATS API extraction (Greenhouse, Lever, Ashby)
 * 2. Direct HTTP Fetch + Clean Markdown/Text parser
 * 3. Firecrawl Scrape API fallback for JS-rendered/protected pages
 */

/**
 * Strips HTML tags, scripts, styles, and extra whitespace
 */
export function cleanHtmlToText(html: string): string {
  if (!html) return "";

  let cleaned = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
    .replace(/<header\b[^<]*(?:(?!<\/header>)<[^<]*)*<\/header>/gi, " ")
    .replace(/<footer\b[^<]*(?:(?!<\/footer>)<[^<]*)*<\/footer>/gi, " ")
    .replace(/<nav\b[^<]*(?:(?!<\/nav>)<[^<]*)*<\/nav>/gi, " ")
    .replace(/<br\s*[\/]?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n/g, "\n\n")
    .trim();

  return cleaned;
}

/**
 * Attempts to fetch full JD via direct ATS REST endpoints if applicable
 */
async function tryFetchAtsApi(url: string): Promise<string | null> {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split("/").filter(Boolean);

    // Lever: https://jobs.lever.co/companyName/jobId
    if (host.includes("jobs.lever.co") && parts.length >= 2) {
      const [company, jobId] = parts;
      const res = await fetch(`https://api.lever.co/v0/postings/${company}/${jobId}`);
      if (res.ok) {
        const data = await res.json();
        return `${data.text || ""}\n\n${data.descriptionPlain || cleanHtmlToText(data.description || "")}\n\n${(data.lists || []).map((l: any) => `${l.text}:\n${cleanHtmlToText(l.content)}`).join("\n\n")}`;
      }
    }

    // Greenhouse: https://boards.greenhouse.io/companyName/jobs/jobId
    if (host.includes("boards.greenhouse.io") && parts.length >= 3 && parts[1] === "jobs") {
      const [company, , jobId] = parts;
      const res = await fetch(`https://boards-api.greenhouse.io/v1/boards/${company}/jobs/${jobId}`);
      if (res.ok) {
        const data = await res.json();
        return `${data.title || ""}\n\n${cleanHtmlToText(data.content || "")}`;
      }
    }
  } catch (err) {
    // Non-critical, fallback to standard fetch
  }
  return null;
}

/**
 * Fetches page content using Firecrawl Scrape API
 */
async function fetchViaFirecrawlScrape(url: string, apiKey: string): Promise<string | null> {
  if (!apiKey) return null;
  try {
    const res = await fetch("https://api.firecrawl.dev/v2/scrape", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        url,
        formats: ["markdown"],
        onlyMainContent: true,
        timeout: 10000,
      }),
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data.data?.markdown || data.data?.text || null;
  } catch (err) {
    return null;
  }
}

/**
 * Fetches the full job description from a given URL using cascading strategies.
 * Returns the best available full text, or the existing snippet fallback.
 */
export async function fetchFullJobDescription(
  url: string,
  existingSnippet = "",
  firecrawlApiKey = ""
): Promise<string> {
  if (!url) return existingSnippet;

  // 1. Try ATS Direct Endpoint
  const atsContent = await tryFetchAtsApi(url);
  if (atsContent && atsContent.length > 200) {
    return atsContent.slice(0, 12000);
  }

  // 2. Try Standard Direct HTTP Fetch
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);

    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
    });
    clearTimeout(timeout);

    if (res.ok) {
      const html = await res.text();
      const text = cleanHtmlToText(html);
      if (text.length > 400) {
        return text.slice(0, 12000);
      }
    }
  } catch (_) {
    // Timeout or blocked, proceed to Firecrawl
  }

  // 3. Fallback to Firecrawl Scrape for JS-rendered / protected pages
  if (firecrawlApiKey) {
    const firecrawlContent = await fetchViaFirecrawlScrape(url, firecrawlApiKey);
    if (firecrawlContent && firecrawlContent.length > 200) {
      return firecrawlContent.slice(0, 12000);
    }
  }

  // 4. Return original snippet if page fetch was unable to get more details
  return existingSnippet;
}
