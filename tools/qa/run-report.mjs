import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const version = 1;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const completedCase = entry => typeof entry?.id === 'string' && ['PASS', 'FAIL'].includes(entry.status) && typeof entry.detail === 'string';

export function newReport(metadata, suites, resume) {
  const plannedSuites = suites.map(suite => suite.id);
  const report = { schema: version, ...metadata, plannedSuites, completedSuites: [], cases: [] };
  if (!resume) return report;

  const prior = JSON.parse(readFileSync(resume, 'utf8'));
  if (prior?.schema !== version) throw Error('Unsupported QA report. Start a new run.');
  if (prior.zipSHA256 !== metadata.zipSHA256) throw Error('Resume requires the same ZIP SHA-256.');
  if (prior.planSHA256 !== metadata.planSHA256 || !same(prior.plannedSuites, plannedSuites)) {
    throw Error('Resume requires the same suite plan and fixture code.');
  }
  const completed = prior.completedSuites;
  if (!Array.isArray(completed) || new Set(completed).size !== completed.length || completed.some(id => !plannedSuites.includes(id)) ||
      !Array.isArray(prior.cases)) throw Error('Invalid suite checkpoint in the QA report.');
  const cases = prior.cases.filter(entry => completed.includes(`${entry?.theme}/${entry?.group}`));
  if (!cases.every(completedCase) || completed.some(id => !cases.some(entry => `${entry.theme}/${entry.group}` === id))) {
    throw Error('Incomplete case results in the QA checkpoint.');
  }
  return { ...report, resumedFrom: resume, carriedSuites: [...completed], completedSuites: [...completed], cases };
}

function suiteCases(suite, outcome) {
  const { group, theme, expectedChecks } = suite;
  if (outcome?.status === 'FAIL' && typeof outcome.detail === 'string') {
    return [{ id: group, group, theme, status: 'FAIL', detail: outcome.detail }];
  }
  if (outcome?.status === 'BLOCKED' && typeof outcome.detail === 'string') throw Error(outcome.detail);
  if (outcome?.status !== 'COMPLETED') throw Error('Missing confirmed browser outcome.');
  const { result } = outcome;
  if (expectedChecks && (result?.checks?.length !== expectedChecks || result.passed !== expectedChecks)) {
    throw Error('Incomplete baseline result.');
  }
  const cases = result?.cases ?? (Array.isArray(result?.checks) && result.checks.map((detail, i) => ({
    id: `${group}-${i + 1}`, status: 'PASS', detail,
  })));
  if (!Array.isArray(cases) || !cases.length || !cases.every(completedCase)) throw Error('Incomplete case result.');
  return cases.map(entry => ({ ...entry, group, theme }));
}

export async function runSuites(report, suites, execute, checkpoint) {
  for (const suite of suites) {
    if (report.completedSuites.includes(suite.id)) continue;
    try {
      report.cases.push(...suiteCases(suite, await execute(suite)));
      report.completedSuites.push(suite.id);
    } catch (error) {
      report.cases.push({ id: suite.group, group: suite.group, theme: suite.theme, status: 'BLOCKED', detail: error.message });
      checkpoint();
      break;
    }
    checkpoint();
  }
}

export function saveReport(output, report) {
  report.finishedAt = new Date().toISOString();
  report.passed = report.cases.filter(entry => entry.status === 'PASS').length;
  report.failed = report.cases.filter(entry => entry.status === 'FAIL').length;
  report.blocked = report.cases.filter(entry => entry.status === 'BLOCKED').length;
  report.pendingSuites = report.plannedSuites.filter(id => !report.completedSuites.includes(id));
  report.complete = !report.selectedGroup && !report.failed && !report.blocked && !report.pendingSuites.length;
  const escape = value => String(value ?? '').replaceAll('|', '\\|').replace(/\r?\n/g, ' ');
  const json = join(output, 'report.json');
  writeFileSync(`${json}.tmp`, JSON.stringify(report, null, 2) + '\n');
  renameSync(`${json}.tmp`, json);
  writeFileSync(join(output, 'report.md'), `# ChuchoTriz ${report.version} — ${report.mode}${report.selectedGroup ? ' (PARTIAL: ' + report.selectedGroup + ')' : ''}\n\n` +
    `Commit: ${report.commit}${report.dirty ? ' (working tree modified)' : ''}\n\n` +
    `${report.passed} PASS / ${report.failed} FAIL / ${report.blocked} BLOCKED. Synthetic data only.\n\n` +
    `Expected: ${report.plannedSuites.join(', ')}.\nCompleted: ${report.completedSuites.join(', ')}.\nPending: ${report.pendingSuites.join(', ')}.\n` +
    (report.resumedFrom ? `Resumed from: ${report.resumedFrom}.\n` : '') +
    '\n| Theme | Group | Case | Result | Detail |\n| --- | --- | --- | --- | --- |\n' +
    report.cases.map(entry => `| ${escape(entry.theme)} | ${escape(entry.group)} | ${escape(entry.id)} | ${entry.status} | ${escape(entry.detail)} |`).join('\n') +
    `\n\nManual: ${report.manual}\n`);
}
