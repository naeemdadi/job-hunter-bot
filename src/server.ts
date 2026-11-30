import * as http from "node:http";
import * as url from "node:url";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import process from "node:process";
import { jobDb } from "./database.ts";
import { runJobSync } from "./scraper.ts";
import { baseResumePdfPath } from "./paths.ts";

let isSyncRunning = false;
let lastSyncResult: any = null;

export function renderDashboardHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Job Hunter AI — Candidate Radar</title>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;600&display=swap" rel="stylesheet">
  <style>
    :root {
      --bg-base: #0B0F19;
      --bg-surface: #111827;
      --bg-surface-elevated: #1F2937;
      --border-subtle: #374151;
      --border-focus: #6366F1;
      --text-primary: #F9FAFB;
      --text-secondary: #9CA3AF;
      --text-muted: #6B7280;
      --accent-primary: #6366F1;
      --accent-hover: #4F46E5;
      --badge-apply-now-bg: rgba(16, 185, 129, 0.15);
      --badge-apply-now-text: #34D399;
      --badge-apply-now-border: rgba(16, 185, 129, 0.3);
      --badge-apply-bg: rgba(59, 130, 246, 0.15);
      --badge-apply-text: #60A5FA;
      --badge-apply-border: rgba(59, 130, 246, 0.3);
      --badge-consider-bg: rgba(245, 158, 11, 0.15);
      --badge-consider-text: #FBBF24;
      --badge-consider-border: rgba(245, 158, 11, 0.3);
      --badge-skip-bg: rgba(239, 68, 68, 0.15);
      --badge-skip-text: #F87171;
      --badge-skip-border: rgba(239, 68, 68, 0.3);
    }

    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      background-color: var(--bg-base);
      color: var(--text-primary);
      line-height: 1.5;
      padding-bottom: 60px;
    }

    header {
      background-color: rgba(17, 24, 39, 0.85);
      backdrop-filter: blur(12px);
      border-bottom: 1px solid var(--border-subtle);
      position: sticky;
      top: 0;
      z-index: 40;
      padding: 16px 24px;
    }

    .header-inner {
      max-width: 1400px;
      margin: 0 auto;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 16px;
      flex-wrap: wrap;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .brand-logo {
      font-size: 24px;
      background: linear-gradient(135deg, #6366F1, #EC4899);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      font-weight: 700;
      letter-spacing: -0.5px;
    }

    .brand-badge {
      background: rgba(99, 102, 241, 0.15);
      color: #A5B4FC;
      border: 1px solid rgba(99, 102, 241, 0.3);
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 9999px;
      font-weight: 600;
    }

    .header-actions {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 8px 16px;
      font-size: 13px;
      font-weight: 600;
      border-radius: 8px;
      cursor: pointer;
      transition: all 0.15s ease;
      border: 1px solid transparent;
      text-decoration: none;
    }

    .btn-primary {
      background-color: var(--accent-primary);
      color: white;
    }
    .btn-primary:hover { background-color: var(--accent-hover); }
    .btn-primary:disabled { opacity: 0.5; cursor: not-allowed; }

    .btn-danger {
      background-color: rgba(239, 68, 68, 0.12);
      color: #F87171;
      border-color: rgba(239, 68, 68, 0.3);
    }
    .btn-danger:hover {
      background-color: rgba(239, 68, 68, 0.25);
      border-color: #EF4444;
      color: #FCA5A5;
    }

    .container {
      max-width: 1400px;
      margin: 24px auto;
      padding: 0 24px;
    }

    /* Stats Grid */
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: 14px;
      margin-bottom: 24px;
    }

    .stat-card {
      background-color: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 4px;
      cursor: pointer;
      transition: transform 0.15s ease, border-color 0.15s ease;
    }
    .stat-card:hover {
      transform: translateY(-2px);
      border-color: var(--border-focus);
    }

    .stat-label {
      font-size: 12px;
      color: var(--text-secondary);
      font-weight: 500;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }

    .stat-val {
      font-size: 26px;
      font-weight: 700;
      color: var(--text-primary);
      font-family: 'JetBrains Mono', monospace;
    }

    .stat-card.apply-now { border-left: 4px solid #10B981; }
    .stat-card.apply { border-left: 4px solid #3B82F6; }
    .stat-card.consider { border-left: 4px solid #F59E0B; }
    .stat-card.applied { border-left: 4px solid #8B5CF6; }
    .stat-card.not-fit { border-left: 4px solid #EF4444; }

    /* Filter Bar */
    .filter-bar {
      background-color: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 16px;
      margin-bottom: 24px;
      display: flex;
      gap: 12px;
      flex-wrap: wrap;
      align-items: center;
    }

    .search-input {
      flex: 1;
      min-width: 250px;
      background-color: var(--bg-surface-elevated);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      padding: 9px 14px;
      border-radius: 8px;
      font-size: 14px;
      outline: none;
    }
    .search-input:focus { border-color: var(--border-focus); }

    select.filter-select {
      background-color: var(--bg-surface-elevated);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      padding: 9px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 500;
      outline: none;
      cursor: pointer;
    }
    select.filter-select:focus { border-color: var(--border-focus); }

    /* Jobs List */
    .jobs-grid {
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    .job-card {
      background-color: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 12px;
      padding: 20px 24px;
      transition: all 0.2s ease;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 24px;
    }
    .job-card:hover {
      border-color: #4B5563;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
    }

    .job-main {
      flex: 1;
      min-width: 0;
    }

    .job-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 8px;
    }

    .job-title-row {
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }

    .job-title {
      font-size: 17px;
      font-weight: 700;
      color: var(--text-primary);
      text-decoration: none;
    }
    .job-title:hover { color: #818CF8; }

    .company-badge {
      font-size: 13px;
      font-weight: 600;
      color: #818CF8;
      background: rgba(99, 102, 241, 0.12);
      border: 1px solid rgba(99, 102, 241, 0.25);
      padding: 2px 8px;
      border-radius: 6px;
    }

    .match-score {
      font-size: 12px;
      font-weight: 700;
      color: #34D399;
      background: rgba(16, 185, 129, 0.15);
      border: 1px solid rgba(16, 185, 129, 0.3);
      padding: 3px 10px;
      border-radius: 9999px;
      font-family: 'JetBrains Mono', monospace;
      white-space: nowrap;
    }

    .priority-badge {
      font-size: 11px;
      font-weight: 700;
      padding: 3px 8px;
      border-radius: 4px;
      font-family: 'JetBrains Mono', monospace;
    }
    .badge-apply-now {
      background: var(--badge-apply-now-bg);
      color: var(--badge-apply-now-text);
      border: 1px solid var(--badge-apply-now-border);
    }
    .badge-apply {
      background: var(--badge-apply-bg);
      color: var(--badge-apply-text);
      border: 1px solid var(--badge-apply-border);
    }
    .badge-consider {
      background: var(--badge-consider-bg);
      color: var(--badge-consider-text);
      border: 1px solid var(--badge-consider-border);
    }
    .badge-skip {
      background: var(--badge-skip-bg);
      color: var(--badge-skip-text);
      border: 1px solid var(--badge-skip-border);
    }

    .job-meta {
      display: flex;
      align-items: center;
      gap: 12px;
      font-size: 12px;
      color: var(--text-secondary);
      flex-wrap: wrap;
      margin-bottom: 10px;
    }

    .job-meta-item {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .tech-pills-row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-bottom: 10px;
    }

    .tech-pill {
      background-color: var(--bg-surface-elevated);
      border: 1px solid #374151;
      color: #93C5FD;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 6px;
      font-family: 'JetBrains Mono', monospace;
    }

    .job-recs {
      background: rgba(31, 41, 55, 0.6);
      border-left: 3px solid #6366F1;
      padding: 8px 12px;
      border-radius: 0 8px 8px 0;
      font-size: 13px;
      color: #E5E7EB;
      margin-top: 6px;
    }

    .job-actions {
      width: 175px;
      flex-shrink: 0;
      display: flex;
      flex-direction: column;
      gap: 8px;
      align-items: stretch;
    }

    .job-actions .btn {
      width: 100%;
      text-align: center;
      justify-content: center;
    }

    .status-select {
      background-color: var(--bg-surface-elevated);
      border: 1px solid var(--border-subtle);
      color: var(--text-primary);
      padding: 6px 10px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      width: 100%;
    }

    /* Modal */
    .modal-overlay {
      position: fixed;
      top: 0; left: 0; right: 0; bottom: 0;
      background: rgba(0, 0, 0, 0.75);
      backdrop-filter: blur(8px);
      z-index: 100;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 20px;
    }
    .modal-overlay.active { display: flex; }

    .modal-card {
      background-color: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 16px;
      max-width: 800px;
      width: 100%;
      max-height: 90vh;
      display: flex;
      flex-direction: column;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6);
    }

    .modal-header {
      padding: 20px;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }

    .modal-body {
      padding: 24px;
      overflow-y: auto;
      font-size: 14px;
      color: #D1D5DB;
    }

    .modal-body pre {
      background-color: var(--bg-base);
      border: 1px solid var(--border-subtle);
      padding: 16px;
      border-radius: 8px;
      overflow-x: auto;
      white-space: pre-wrap;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      color: #A5B4FC;
    }

    .close-btn {
      background: transparent;
      border: none;
      color: var(--text-secondary);
      font-size: 20px;
      cursor: pointer;
    }
  </style>
</head>
<body>

  <header>
    <div class="header-inner">
      <div class="brand">
        <div class="brand-logo">⚡️ Job Hunter AI</div>
        <div class="brand-badge">Local SQLite Edition</div>
      </div>
      <div class="header-actions">
        <button id="syncBtn" class="btn btn-primary" onclick="triggerSync()">
          <span>🔄 Run Discovery Sync</span>
        </button>
      </div>
    </div>
  </header>

  <div class="container">
    <!-- Stats Overview -->
    <div class="stats-grid">
      <div class="stat-card apply-now" onclick="setFilter('priority', 'APPLY NOW')">
        <div class="stat-label">🚀 Apply Now</div>
        <div class="stat-val" id="statApplyNow">0</div>
      </div>
      <div class="stat-card apply" onclick="setFilter('priority', 'APPLY')">
        <div class="stat-label">🟢 Apply (85-89)</div>
        <div class="stat-val" id="statApply">0</div>
      </div>
      <div class="stat-card consider" onclick="setFilter('priority', 'CONSIDER')">
        <div class="stat-label">🟡 Consider (78-84)</div>
        <div class="stat-val" id="statConsider">0</div>
      </div>
      <div class="stat-card applied" onclick="setFilter('status', 'APPLIED')">
        <div class="stat-label">✅ Applied</div>
        <div class="stat-val" id="statApplied">0</div>
      </div>
      <div class="stat-card" style="border-color: rgba(245, 158, 11, 0.4); background: rgba(245, 158, 11, 0.05);" onclick="setFilter('status', 'INTERVIEWING')">
        <div class="stat-label" style="color: #F59E0B;">🔥 Interviews</div>
        <div class="stat-val" id="statInterviewing" style="color: #F59E0B;">0</div>
      </div>
      <div class="stat-card not-fit" onclick="setFilter('status', 'NOT_FIT')">
        <div class="stat-label">❌ Not Fit</div>
        <div class="stat-val" id="statNotFit">0</div>
      </div>
      <div class="stat-card" onclick="setFilter('all', '')">
        <div class="stat-label">📦 Total Stored</div>
        <div class="stat-val" id="statTotal">0</div>
      </div>
    </div>

    <!-- Filter Bar -->
    <div class="filter-bar">
      <input type="text" id="searchInput" class="search-input" placeholder="🔍 Search title, company, stack, or JD..." oninput="debounceSearch()">
      
      <select id="priorityFilter" class="filter-select" onchange="loadJobs()">
        <option value="ALL">All Priorities</option>
        <option value="APPLY NOW" selected>🚀 APPLY NOW (90+)</option>
        <option value="APPLY">🟢 APPLY (85-89)</option>
        <option value="CONSIDER">🟡 CONSIDER (78-84)</option>
        <option value="MAYBE">🟡 MAYBE (70-77)</option>
        <option value="LOW PRIORITY">🔴 LOW PRIORITY / SKIP</option>
      </select>

      <select id="statusFilter" class="filter-select" onchange="loadJobs()">
        <option value="ACTIVE" selected>⚡ Active (Unreviewed)</option>
        <option value="TO_APPLY">📝 To Apply</option>
        <option value="APPLIED">✅ Applied</option>
        <option value="INTERVIEWING">🔥 Interviewing</option>
        <option value="OFFER">🎉 Offer Received</option>
        <option value="REJECTED">⛔ Rejected by Company</option>
        <option value="GHOSTED">👻 Ghosted / No Reply</option>
        <option value="NOT_FIT">❌ Not a Fit</option>
        <option value="ARCHIVED">📦 Archived</option>
        <option value="ALL">All Application Statuses</option>
      </select>

      <select id="archetypeFilter" class="filter-select" onchange="loadJobs()">
        <option value="ALL">All Archetypes</option>
        <option value="product-engineering">Product Engineer</option>
        <option value="full-stack">Full Stack</option>
        <option value="ai-applications">AI Applications</option>
        <option value="founding-engineer">Founding Engineer</option>
        <option value="backend">Backend</option>
        <option value="frontend">Frontend</option>
      </select>
    </div>

    <!-- Job Cards -->
    <div id="jobsList" class="jobs-grid">
      <div style="text-align: center; padding: 40px; color: var(--text-muted);">Loading curated opportunities...</div>
    </div>
  </div>

  <!-- Detail Modal -->
  <div id="jobModal" class="modal-overlay" onclick="closeModal(event)">
    <div class="modal-card" onclick="event.stopPropagation()">
      <div class="modal-header">
        <div id="modalTitle" style="font-size: 18px; font-weight: 700;">Job Assessment Details</div>
        <button class="close-btn" onclick="closeModal()">&times;</button>
      </div>
      <div class="modal-body" id="modalBody"></div>
    </div>
  </div>

  <script>
    let currentJobs = [];
    let searchTimer = null;

    async function loadStats() {
      const res = await fetch('/api/stats');
      const stats = await res.json();
      document.getElementById('statApplyNow').textContent = stats.applyNow;
      document.getElementById('statApply').textContent = stats.apply;
      document.getElementById('statConsider').textContent = stats.consider;
      document.getElementById('statApplied').textContent = stats.applied;
      if (document.getElementById('statInterviewing')) document.getElementById('statInterviewing').textContent = stats.interviewing || 0;
      document.getElementById('statNotFit').textContent = stats.notFit || 0;
      document.getElementById('statTotal').textContent = stats.total;
    }

    async function loadJobs() {
      const priority = document.getElementById('priorityFilter').value;
      const status = document.getElementById('statusFilter').value;
      const archetype = document.getElementById('archetypeFilter').value;
      const search = document.getElementById('searchInput').value;

      const params = new URLSearchParams({
        priorityTier: priority,
        applicationStatus: status,
        roleArchetype: archetype,
        search: search,
        limit: '100'
      });

      try {
        const res = await fetch('/api/jobs?' + params.toString());
        const data = await res.json();
        currentJobs = data.jobs || [];
        renderJobs(currentJobs);
        loadStats();
      } catch (err) {
        console.error('Failed to load jobs:', err);
        document.getElementById('jobsList').innerHTML = '<div style="text-align: center; padding: 40px; color: #EF4444;">Failed to load jobs: ' + escapeHtml(err.message) + '</div>';
      }
    }

    function renderJobs(jobs) {
      const container = document.getElementById('jobsList');
      if (!jobs || jobs.length === 0) {
        container.innerHTML = '<div style="text-align: center; padding: 60px 20px; color: var(--text-muted); font-size: 15px;">No jobs match your current filters. Click <b>Run Discovery Sync</b> to scrape new opportunities.</div>';
        return;
      }

      container.innerHTML = jobs.map(j => {
        let badgeClass = 'badge-skip';
        if (j.priorityTier === 'APPLY NOW') badgeClass = 'badge-apply-now';
        else if (j.priorityTier === 'APPLY') badgeClass = 'badge-apply';
        else if (j.priorityTier === 'CONSIDER') badgeClass = 'badge-consider';
        else if (j.decision === 'MAYBE') badgeClass = 'badge-maybe';

        const matchPct = j.fitRating ? Math.round(j.fitRating * 10) : (j.overallScore || 0);
        const techList = Array.isArray(j.techStack)
          ? j.techStack
          : (typeof j.techStack === 'string' ? j.techStack.split(',').map(s => s.trim()).filter(Boolean) : []);
        const techStackPills = techList.slice(0, 5).map(t =>
          '<span class="tech-pill">' + escapeHtml(t) + '</span>'
        ).join('');

        let formattedDate = 'Recently';
        if (j.postedAt) {
          try {
            const d = new Date(j.postedAt);
            if (!isNaN(d.getTime())) {
              formattedDate = d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
            }
          } catch (_) {}
        }

        return \`
          <div class="job-card" id="job-card-\${j.id}">
            <div class="job-main">
              <div class="job-header">
                <div class="job-title-row">
                  <span class="job-title">\${escapeHtml(j.jobTitle)}</span>
                  <span class="company-badge">\${escapeHtml(j.company)}</span>
                </div>
                <span class="match-score">\${matchPct}% Match</span>
              </div>

              <div class="job-meta">
                <span class="priority-badge \${badgeClass}">\${escapeHtml(j.priorityTier || j.decision || 'PENDING')}</span>
                <span class="job-meta-item">📍 \${escapeHtml(j.location || 'Remote')} (\${escapeHtml(j.workMode || 'Remote')})</span>
                <span class="job-meta-item">💼 \${escapeHtml(j.roleArchetype || 'Engineering')}</span>
                <span class="job-meta-item">🌐 \${escapeHtml(j.sourcePortal || 'Direct ATS')}</span>
                <span class="job-meta-item">🕒 \${escapeHtml(formattedDate)}</span>
              </div>

              \${techStackPills ? '<div class="tech-pills-row">' + techStackPills + '</div>' : ''}

              \${j.recommendedAction ? '<div class="job-recs">💡 ' + escapeHtml(j.recommendedAction) + '</div>' : ''}
            </div>

            <div class="job-actions">
              <button class="btn btn-primary" style="font-size: 12px; padding: 7px 12px; background-color: #8B5CF6;" onclick="showDossierModal(\${j.id})" title="View Live Questions, Answers & Cover Note">✨ Application Dossier</button>
              <a href="\${j.applyLink}" target="_blank" class="btn btn-primary" style="font-size: 12px; padding: 7px 12px;">Apply ↗</a>
              <button class="btn btn-secondary" style="font-size: 12px; padding: 7px 12px;" onclick="showJobDetails(\${j.id})">Fit Assessment</button>
              <button class="btn btn-danger" style="font-size: 12px; padding: 7px 12px;" onclick="markNotFit(\${j.id}, event)" title="Mark as Not a Fit">❌ Not Fit</button>
              <select class="status-select" onchange="updateStatus(\${j.id}, this.value)">
                <option value="TO_APPLY" \${j.applicationStatus === 'TO_APPLY' ? 'selected' : ''}>📝 To Apply</option>
                <option value="APPLIED" \${j.applicationStatus === 'APPLIED' ? 'selected' : ''}>✅ Applied</option>
                <option value="INTERVIEWING" \${j.applicationStatus === 'INTERVIEWING' ? 'selected' : ''}>🔥 Interviewing</option>
                <option value="OFFER" \${j.applicationStatus === 'OFFER' ? 'selected' : ''}>🎉 Offer</option>
                <option value="REJECTED" \${j.applicationStatus === 'REJECTED' ? 'selected' : ''}>⛔ Rejected</option>
                <option value="GHOSTED" \${j.applicationStatus === 'GHOSTED' ? 'selected' : ''}>👻 Ghosted</option>
                <option value="NOT_FIT" \${j.applicationStatus === 'NOT_FIT' ? 'selected' : ''}>❌ Not a Fit</option>
                <option value="ARCHIVED" \${j.applicationStatus === 'ARCHIVED' ? 'selected' : ''}>📦 Archived</option>
              </select>
            </div>
          </div>
        \`;
      }).join('');
    }

    async function showDossierModal(jobId) {
      const job = currentJobs.find(j => j.id === jobId);
      if (!job) return;

      document.getElementById('modalTitle').textContent = '🎯 Application Dossier: ' + job.jobTitle + ' @ ' + job.company;
      document.getElementById('modalBody').innerHTML = \`
        <div style="text-align: center; padding: 40px; color: #9CA3AF;">
          <div style="font-size: 24px; margin-bottom: 12px;">⏳</div>
          <div style="font-size: 16px; font-weight: 600; color: #E5E7EB; margin-bottom: 6px;">Inspecting Live Application Portal...</div>
          <div style="font-size: 13px;">Extracting exact questions & synthesizing answers via Antigravity Agent & Knowledge Base.</div>
        </div>
      \`;
      document.getElementById('jobModal').classList.add('active');

      try {
        const res = await fetch('/api/jobs/' + jobId + '/dossier');
        const data = await res.json();
        if (data.error) throw new Error(data.error);

        let questionsHtml = '';
        if (data.solvedQuestions && data.solvedQuestions.length > 0) {
          questionsHtml = data.solvedQuestions.map((q, idx) => \`
            <div style="background-color: var(--bg-surface-elevated); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 14px; margin-bottom: 14px;">
              <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
                <div style="font-weight: 600; color: #F3F4F6; font-size: 14px; flex: 1;">
                  <span style="color: #818CF8; margin-right: 6px;">Q\${idx + 1}:</span> \${escapeHtml(q.question)}
                </div>
                <button class="btn btn-secondary" style="font-size: 11px; padding: 4px 8px; margin-left: 10px; border-color: #10B981; color: #34D399;" onclick="copyText('\${escapeHtml(q.answer).replace(/'/g, "\\\\'")}', this)">📋 Copy Answer</button>
              </div>
              \${q.sourceStory ? '<div style="font-size: 11px; color: #9CA3AF; margin-bottom: 6px;">Source: ' + escapeHtml(q.sourceStory) + '</div>' : ''}
              <pre style="background: var(--bg-base); padding: 10px; border-radius: 6px; font-size: 13px; color: #D1D5DB; white-space: pre-wrap; margin: 0;">\${escapeHtml(q.answer)}</pre>
            </div>
          \`).join('');
        } else {
          questionsHtml = '<div style="color: var(--text-muted); font-size: 13px; margin-bottom: 16px;">No custom screening questions detected on live form.</div>';
        }

        let standardFieldsHtml = Object.entries(data.standardFields || {}).map(([k, v]) => \`
          <div style="display: flex; justify-content: space-between; align-items: center; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.05);">
            <span style="color: #9CA3AF; font-size: 12px;">\${escapeHtml(k)}:</span>
            <div style="display: flex; align-items: center; gap: 8px;">
              <code style="font-size: 12px; color: #E5E7EB;">\${escapeHtml(v)}</code>
              <button class="btn btn-secondary" style="font-size: 10px; padding: 2px 6px;" onclick="copyText('\${escapeHtml(v).replace(/'/g, "\\\\'")}', this)">📋</button>
            </div>
          </div>
        \`).join('');

        document.getElementById('modalBody').innerHTML = \`
          <div style="display: flex; gap: 10px; margin-bottom: 16px; border-bottom: 1px solid var(--border-subtle); padding-bottom: 10px;">
            <span class="tech-pill" style="background: rgba(99,102,241,0.2); color: #818CF8;">🏢 \${escapeHtml(data.companyIntel?.coreProduct || data.company)}</span>
            <span class="tech-pill">🛠️ \${(data.companyIntel?.techFocus || []).slice(0, 4).join(', ')}</span>
          </div>

          <!-- Cover Note Section -->
          <div style="margin-bottom: 20px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
              <h4 style="color: #818CF8; margin: 0; font-size: 15px;">✉️ Targeted Cover Note:</h4>
              <button class="btn btn-secondary" style="font-size: 12px; padding: 4px 10px; border-color: #10B981; color: #34D399;" onclick="copyText('\${escapeHtml(data.coverLetter).replace(/'/g, "\\\\'")}', this)">📋 Copy Cover Note</button>
            </div>
            <pre style="background: var(--bg-surface-elevated); padding: 14px; border-radius: 8px; border: 1px solid var(--border-subtle); color: #E5E7EB; white-space: pre-wrap; font-size: 13px; line-height: 1.5;">\${escapeHtml(data.coverLetter)}</pre>
          </div>

          <!-- Live Form Questions Section -->
          <div style="margin-bottom: 20px;">
            <h4 style="color: #FBBF24; margin-bottom: 10px; font-size: 15px;">❓ Live Application Questions & Answers:</h4>
            \${questionsHtml}
          </div>

          <!-- Quick Copy Fields -->
          <div style="margin-bottom: 20px; background: var(--bg-surface-elevated); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 14px;">
            <h4 style="color: #9CA3AF; margin-bottom: 8px; font-size: 13px;">📋 Quick Profile Fields</h4>
            \${standardFieldsHtml}
          </div>

          <!-- Modal Footer -->
          <div style="margin-top: 20px; display: flex; gap: 10px; justify-content: flex-end; align-items: center; border-top: 1px solid var(--border-subtle); padding-top: 16px;">
            <button class="btn btn-danger" onclick="markNotFit(\${job.id}); closeModal();">❌ Mark Not a Fit</button>
            <a href="/api/resume/base" target="_blank" class="btn btn-secondary" style="border-color: #6366F1; color: #818CF8;">📄 View Base Resume PDF ↗</a>
            <button class="btn btn-secondary" onclick="updateStatus(\${job.id}, 'APPLIED'); closeModal();">✅ Mark Applied</button>
            <a href="\${job.applyLink}" target="_blank" class="btn btn-primary" style="background: #10B981;">Apply on ATS ↗</a>
          </div>
        \`;
      } catch (err) {
        document.getElementById('modalBody').innerHTML = \`
          <div style="text-align: center; padding: 30px; color: #EF4444;">
            <div style="font-size: 20px; font-weight: 600; margin-bottom: 8px;">Failed to Generate Dossier</div>
            <div style="font-size: 13px; color: #D1D5DB; margin-bottom: 16px;">\${escapeHtml(err.message)}</div>
            <button class="btn btn-secondary" onclick="showJobDetails(\${jobId})">View Standard Assessment</button>
          </div>
        \`;
      }
    }

    function copyText(text, btn) {
      navigator.clipboard.writeText(text).then(() => {
        const original = btn.textContent;
        btn.textContent = '✅ Copied!';
        setTimeout(() => { btn.textContent = original; }, 2000);
      });
    }

    function showJobDetails(jobId) {
      const job = currentJobs.find(j => j.id === jobId);
      if (!job) return;

      document.getElementById('modalTitle').textContent = job.jobTitle + ' @ ' + job.company;
      document.getElementById('modalBody').innerHTML = \`
        <div style="margin-bottom: 16px;">
          <h4 style="color: #818CF8; margin-bottom: 8px;">AI Fit & Match Assessment:</h4>
          <pre>\${escapeHtml(job.prosCons || 'No pros/cons generated yet.')}</pre>
        </div>
        <div>
          <h4 style="color: #9CA3AF; margin-bottom: 8px;">Full Job Description:</h4>
          <pre style="max-height: 300px; color: #D1D5DB;">\${escapeHtml(job.snippetSummary || 'No description available.')}</pre>
        </div>
        <div style="margin-top: 20px; display: flex; gap: 10px; justify-content: flex-end; align-items: center; border-top: 1px solid var(--border-subtle); padding-top: 16px;">
          <button class="btn btn-danger" onclick="markNotFit(\${job.id}); closeModal();">❌ Mark Not a Fit</button>
          <button class="btn btn-primary" style="background-color: #8B5CF6;" onclick="showDossierModal(\${job.id})">✨ Application Dossier</button>
          <button class="btn btn-secondary" onclick="updateStatus(\${job.id}, 'APPLIED'); closeModal();">✅ Mark Applied</button>
          <a href="\${job.applyLink}" target="_blank" class="btn btn-primary">Apply ↗</a>
        </div>
      \`;
      document.getElementById('jobModal').classList.add('active');
    }

    async function triggerAutoApply(jobId, event) {
      if (event) event.stopPropagation();
      const btn = event?.target;
      const originalText = btn ? btn.textContent : '';
      if (btn) btn.textContent = '⏳ Launching...';
      try {
        const res = await fetch('/api/jobs/' + jobId + '/auto-apply', { method: 'POST' });
        const data = await res.json();
        if (data.error) alert('Auto-apply: ' + data.error);
      } catch (e) {
        alert('Failed to trigger auto-apply: ' + e.message);
      } finally {
        if (btn) btn.textContent = originalText || '⚡ Auto-Fill';
      }
    }

    function closeModal(event) {
      document.getElementById('jobModal').classList.remove('active');
    }

    async function updateStatus(jobId, status) {
      const card = document.getElementById('job-card-' + jobId);
      const currentStatusFilter = document.getElementById('statusFilter').value;
      if (card && (status === 'NOT_FIT' || status === 'ARCHIVED' || status === 'APPLIED') && currentStatusFilter === 'ACTIVE') {
        card.style.transition = 'all 0.25s ease';
        card.style.opacity = '0';
        card.style.transform = 'scale(0.92) translateY(-10px)';
        setTimeout(() => {
          card.remove();
          const list = document.getElementById('jobsList');
          if (list && list.children.length === 0) {
            list.innerHTML = '<div style="text-align: center; padding: 60px 20px; color: var(--text-muted); font-size: 15px;">All jobs in this view have been reviewed! 🎉</div>';
          }
        }, 250);
      }

      await fetch('/api/jobs/' + jobId + '/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status })
      });
      loadStats();
    }

    async function markNotFit(jobId, event) {
      if (event) event.stopPropagation();
      const card = document.getElementById('job-card-' + jobId);
      if (card) {
        card.style.transition = 'all 0.25s ease';
        card.style.opacity = '0';
        card.style.transform = 'scale(0.92) translateY(-10px)';
        setTimeout(() => {
          card.remove();
          const list = document.getElementById('jobsList');
          if (list && list.children.length === 0) {
            list.innerHTML = '<div style="text-align: center; padding: 60px 20px; color: var(--text-muted); font-size: 15px;">All jobs in this view have been reviewed! 🎉</div>';
          }
        }, 250);
      }

      await fetch('/api/jobs/' + jobId + '/status', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'NOT_FIT' })
      });
      loadStats();
    }

    async function triggerSync() {
      const btn = document.getElementById('syncBtn');
      btn.disabled = true;
      btn.innerHTML = '<span>⏳ Scraping & Screening...</span>';

      try {
        const res = await fetch('/api/sync', { method: 'POST' });
        const result = await res.json();
        alert('Discovery completed! Discovered: ' + result.totalFound + ', New Stored: ' + result.insertedCount);
        loadJobs();
      } catch (e) {
        alert('Sync failed: ' + e.message);
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<span>🔄 Run Discovery Sync</span>';
      }
    }

    function debounceSearch() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(loadJobs, 300);
    }

    function setFilter(type, val) {
      if (type === 'priority') {
        document.getElementById('priorityFilter').value = val;
      } else if (type === 'status') {
        document.getElementById('statusFilter').value = val;
        document.getElementById('priorityFilter').value = 'ALL';
      } else {
        document.getElementById('priorityFilter').value = 'ALL';
        document.getElementById('statusFilter').value = 'ALL';
      }
      loadJobs();
    }

    function escapeHtml(str) {
      if (!str) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    loadJobs();
  </script>
</body>
</html>`;
}

export function startDashboardServer(port: number = 3333): http.Server {
  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url || "/", `http://localhost:${port}`);
      const pathname = parsedUrl.pathname || "/";
      const method = req.method || "GET";

      // CORS Headers for local development
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type");

      if (method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      // 1. Dashboard UI HTML
      if (pathname === "/" && method === "GET") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(renderDashboardHtml());
        return;
      }

      // 2. GET /api/stats
      if (pathname === "/api/stats" && method === "GET") {
        const stats = jobDb.getStats();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(stats));
        return;
      }

      // 3. GET /api/jobs
      if (pathname === "/api/jobs" && method === "GET") {
        const params = parsedUrl.searchParams;
        const result = jobDb.getJobs({
          priorityTier: params.get("priorityTier") || "ALL",
          applicationStatus: params.get("applicationStatus") || "ALL",
          roleArchetype: params.get("roleArchetype") || "ALL",
          search: params.get("search") || "",
          limit: Number(params.get("limit")) || 50,
          offset: Number(params.get("offset")) || 0,
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
        return;
      }

    // 4. POST /api/jobs/:id/status
    const statusMatch = pathname.match(/^\/api\/jobs\/(\d+)\/status$/);
    if (statusMatch && method === "POST") {
      const jobId = Number(statusMatch[1]);
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        try {
          const { status, notes } = JSON.parse(body);
          jobDb.updateApplicationStatus(jobId, status, notes);
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ success: true, jobId, status }));
        } catch (e: any) {
          res.writeHead(400, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: e.message }));
        }
      });
      return;
    }

    // 5. POST /api/sync (Trigger scraper)
    if (pathname === "/api/sync" && method === "POST") {
      if (isSyncRunning) {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Sync already in progress." }));
        return;
      }
      isSyncRunning = true;
      try {
        console.log("Triggering Job Sync from Web Dashboard...");
        const result = await runJobSync();
        lastSyncResult = result;
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
      } catch (e: any) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      } finally {
        isSyncRunning = false;
      }
      return;
    }

    // 6. POST /api/jobs/:id/auto-apply (Trigger Playwright auto-fill)
    const autoApplyMatch = pathname.match(/^\/api\/jobs\/(\d+)\/auto-apply$/);
    if (autoApplyMatch && method === "POST") {
      const jobId = Number(autoApplyMatch[1]);
      try {
        const { runAutoApply } = await import("./auto_apply/runner.ts");
        runAutoApply(jobId, { headless: false, autoSubmit: false }).catch((e) => {
          console.error(`Auto-apply background error for job ${jobId}:`, e);
        });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ success: true, message: "Browser launched. Auto-filling application form..." }));
      } catch (e: any) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
      return;
    }

    // 8. GET /api/resume/base (Serve base resume PDF)
    if (pathname === "/api/resume/base" && method === "GET") {
      try {
        const baseResumePath = baseResumePdfPath();
        const fileData = await fs.readFile(baseResumePath);
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${path.basename(baseResumePath)}"`,
        });
        res.end(fileData);
      } catch (e: any) {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end(`Base resume PDF unavailable: ${e.message}`);
      }
      return;
    }

    // 9. GET or POST /api/jobs/:id/dossier (Inspect live form questions and generate bespoke answers)
    const dossierMatch = pathname.match(/^\/api\/jobs\/(\d+)\/dossier$/);
    if (dossierMatch && (method === "GET" || method === "POST")) {
      const jobId = Number(dossierMatch[1]);
      try {
        const { generateApplicationDossier } = await import("./agent/dossier_generator.ts");
        const dossier = await generateApplicationDossier(jobId, { forceRefresh: method === "POST" });
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify(dossier));
      } catch (e: any) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: e.message }));
      }
      return;
    }

      // 404
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    } catch (err: any) {
      console.error("Server error:", err);
      if (!res.headersSent) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: err.message || "Internal Server Error" }));
      }
    }
  });

  server.listen(port, () => {
    console.log(`\n==================================================`);
    console.log(` 🚀 Job Hunter AI Local Dashboard Active`);
    console.log(` 🌐 Open in browser: http://localhost:${port}`);
    console.log(`==================================================\n`);
  });

  return server;
}
