export interface JobListing {
  jobTitle: string;
  company: string;
  location: string;
  workMode: "Remote" | "Hybrid" | "On-site" | "Unspecified";
  applyLink: string;
  recruiterEmail?: string;
  recruiterLinkedIn?: string;
  sourcePortal: string;
  dateScraped: string; // YYYY-MM-DD
  snippetSummary: string;
  
  // AI evaluation & ranking fields
  gptStatus?: "Pending" | "Completed" | "Failed";
  decision?: "APPLY" | "MAYBE" | "SKIP";
  bucket?: string;
  priorityTier?: string;
  confidence?: number;
  overallScore?: number;
  freshnessScore?: number;
  ageHours?: number;
  postedAt?: string;
  fitRating?: number;
  eligibilityScore?: number;
  technicalScore?: number;
  roleType?: string;
  locationEligibility?: string;
  remoteEligibility?: string;
  candidateEligible?: "Yes" | "No" | "Uncertain";
  eligibilityConfidence?: number;
  eligibilityReason?: string;
  prosCons?: string;
  recommendedAction?: string;
  techStack?: string;
}
