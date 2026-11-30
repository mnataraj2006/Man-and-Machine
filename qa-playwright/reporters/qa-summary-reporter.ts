import fs from 'node:fs';
import path from 'node:path';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestResult } from '@playwright/test/reporter';

interface FailedEntry {
  title: string;
  file: string;
  category: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  durationMs: number;
  error: string;
  attachments: string[];
}

function classifyCategory(filePath: string): string {
  const norm = filePath.replace(/\\/g, '/').toLowerCase();
  if (norm.includes('/auth/')) return 'Authentication';
  if (norm.includes('/admin/')) return 'Admin';
  if (norm.includes('/client/')) return 'Client';
  if (norm.includes('/employee/')) return 'Employee';
  if (norm.includes('/trainer/')) return 'Trainer';
  if (norm.includes('/biometric/')) return 'Biometric';
  if (norm.includes('/api/')) return 'API & Security';
  if (norm.includes('/responsive/')) return 'Responsive & Performance';
  return 'General';
}

function classifySeverity(category: string, title: string): 'CRITICAL' | 'HIGH' | 'MEDIUM' {
  const lower = title.toLowerCase();
  if (category === 'Authentication' || lower.includes('security') || lower.includes('unauthorized') || lower.includes('403')) {
    return 'CRITICAL';
  }
  if (category === 'Biometric' || category === 'API & Security' || lower.includes('crud') || lower.includes('payment')) {
    return 'HIGH';
  }
  return 'MEDIUM';
}

class QaSummaryReporter implements Reporter {
  private startTime = 0;
  private total = 0;
  private passed = 0;
  private failed = 0;
  private skipped = 0;
  private byCategory = new Map<string, { passed: number; failed: number; skipped: number }>();
  private failures: FailedEntry[] = [];

  onBegin(_config: FullConfig, suite: Suite) {
    this.startTime = Date.now();
    this.total = suite.allTests().length;
  }

  onTestEnd(test: TestCase, result: TestResult) {
    const file = path.relative(process.cwd(), test.location.file);
    const category = classifyCategory(file);
    const bucket = this.byCategory.get(category) || { passed: 0, failed: 0, skipped: 0 };

    if (result.status === 'passed') {
      this.passed += 1;
      bucket.passed += 1;
    } else if (result.status === 'skipped') {
      this.skipped += 1;
      bucket.skipped += 1;
    } else {
      this.failed += 1;
      bucket.failed += 1;
      this.failures.push({
        title: test.titlePath().slice(1).join(' › '),
        file,
        category,
        severity: classifySeverity(category, test.title),
        durationMs: result.duration,
        error: result.error?.message || result.errors.map((e) => e.message).join('\n') || 'Unknown error',
        attachments: result.attachments.map((a) => a.path || a.name).filter(Boolean) as string[],
      });
    }
    this.byCategory.set(category, bucket);
  }

  onEnd(result: FullResult) {
    const durationSec = ((Date.now() - this.startTime) / 1000).toFixed(2);
    const executed = this.passed + this.failed;
    const passPct = executed > 0 ? ((this.passed / executed) * 100).toFixed(1) : '0.0';

    const outDir = path.resolve(process.cwd(), 'test-results');
    fs.mkdirSync(outDir, { recursive: true });

    const categoryRows = Array.from(this.byCategory.entries())
      .map(
        ([cat, stats]) =>
          `<tr><td>${cat}</td><td>${stats.passed}</td><td>${stats.failed}</td><td>${stats.skipped}</td></tr>`
      )
      .join('\n');

    const failureRows = this.failures
      .map(
        (f) =>
          `<tr>
            <td><strong>${f.severity}</strong></td>
            <td>${f.category}</td>
            <td>${f.file}</td>
            <td>${f.title}</td>
            <td><pre style="white-space:pre-wrap;max-width:480px">${f.error.replace(/</g, '&lt;')}</pre></td>
            <td>${f.attachments.join('<br/>')}</td>
          </tr>`
      )
      .join('\n');

    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Man & Machine QA Automation Summary</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background:#0b0b0b; color:#f5f5f5; padding:24px; }
    h1, h2 { color:#f5f5f5; }
    .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(160px,1fr)); gap:12px; margin:16px 0 24px; }
    .card { background:#181818; border:1px solid #303030; border-radius:10px; padding:14px; }
    .label { font-size:12px; color:#9a9a9a; text-transform:uppercase; }
    .val { font-size:24px; font-weight:700; margin-top:4px; }
    table { width:100%; border-collapse:collapse; margin-bottom:24px; background:#141414; }
    th, td { border:1px solid #2b2b2b; padding:10px; text-align:left; font-size:13px; vertical-align:top; }
    th { background:#1f1f1f; text-transform:uppercase; font-size:11px; color:#b8b8b8; }
  </style>
</head>
<body>
  <h1>Man &amp; Machine — Automated QA Summary Report</h1>
  <p>Status: <strong>${result.status.toUpperCase()}</strong> • Duration: <strong>${durationSec}s</strong></p>
  <div class="cards">
    <div class="card"><div class="label">Total</div><div class="val">${this.total}</div></div>
    <div class="card"><div class="label">Passed</div><div class="val" style="color:#34d399">${this.passed}</div></div>
    <div class="card"><div class="label">Failed</div><div class="val" style="color:#f87171">${this.failed}</div></div>
    <div class="card"><div class="label">Skipped</div><div class="val" style="color:#fbbf24">${this.skipped}</div></div>
    <div class="card"><div class="label">Pass %</div><div class="val">${passPct}%</div></div>
  </div>
  <h2>Results by Module</h2>
  <table>
    <thead><tr><th>Module</th><th>Passed</th><th>Failed</th><th>Skipped</th></tr></thead>
    <tbody>${categoryRows}</tbody>
  </table>
  <h2>Failures &amp; Artifacts (${this.failures.length})</h2>
  <table>
    <thead><tr><th>Severity</th><th>Category</th><th>File</th><th>Test</th><th>Error Details</th><th>Attachments</th></tr></thead>
    <tbody>${failureRows || '<tr><td colspan="6">No failures recorded.</td></tr>'}</tbody>
  </table>
</body>
</html>`;

    fs.writeFileSync(path.join(outDir, 'qa-summary.html'), html, 'utf8');
  }
}

export default QaSummaryReporter;
