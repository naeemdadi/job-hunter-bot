import { isRelevantEngineeringTitle } from "../src/scraper.ts";

async function testHnParser() {
  console.log("--- Testing HN Parser ---");
  const threadRes = await fetch("https://hn.algolia.com/api/v1/search_by_date?tags=story,author_whoishiring&query=Ask%20HN:%20Who%20is%20hiring&hitsPerPage=1");
  const threadData = await threadRes.json();
  const story = threadData.hits?.find((h: any) => h.title?.includes("Who is hiring?"));
  if (!story) {
    console.log("No HN story found");
    return;
  }
  console.log("Story:", story.title, "ID:", story.objectID);

  const commentsRes = await fetch(`https://hn.algolia.com/api/v1/search?tags=comment,story_${story.objectID}&hitsPerPage=100`);
  const commentsData = await commentsRes.json();
  
  const parsedJobs = [];
  for (const c of commentsData.hits || []) {
    const rawHtml = c.comment_text || "";
    if (!rawHtml || rawHtml.length < 50) continue;
    
    const text = rawHtml
      .replace(/<p>/gi, "\n\n")
      .replace(/<a\s+(?:[^>]*?\s+)?href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "$1")
      .replace(/<[^>]+>/g, " ")
      .replace(/&#x2F;/g, "/")
      .replace(/&amp;/g, "&")
      .replace(/&quot;/g, '"')
      .replace(/&#x27;/g, "'")
      .trim();

    const firstLine = text.split("\n")[0] || "";
    const parts = firstLine.split("|").map((p) => p.trim());
    
    // Top-level HN hiring comments usually have "Company | Role | Location | ..." format
    if (parts.length >= 2) {
      const company = parts[0];
      const role = parts[1];
      const location = parts[2] || "Remote / Unspecified";
      
      if (isRelevantEngineeringTitle(role) || isRelevantEngineeringTitle(firstLine)) {
        // Extract links & emails
        const emails = [...text.matchAll(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g)].map(m => m[0]);
        const links = [...text.matchAll(/https?:\/\/[^\s<">]+/g)].map(m => m[0]);
        const applyLink = links[0] || `https://news.ycombinator.com/item?id=${c.objectID}`;

        parsedJobs.push({
          company,
          role,
          location,
          email: emails[0] || "",
          applyLink,
          textLength: text.length
        });
      }
    }
  }

  console.log(`Parsed ${parsedJobs.length} eligible engineering jobs from HN Who is Hiring thread.`);
  if (parsedJobs.length > 0) {
    console.log("Sample HN parsed job:", parsedJobs[0]);
  }
}

testHnParser();
