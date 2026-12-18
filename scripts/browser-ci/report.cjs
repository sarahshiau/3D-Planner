const fs = require('node:fs');
const path = require('node:path');
const { stripVTControlCharacters } = require('node:util');

function redact(value) {
  return stripVTControlCharacters(String(value))
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
    .replace(/((?:authorization|set-cookie|cookie)["']?\s*[:=]\s*)[^\r\n]+/gi, '$1[redacted]')
    .replace(
      /(\b(?:userId|username|password|passwd|key|token|access_token|refresh_token|sessionId|session_id|api[_-]?key|secret)["']?\s*[:=]\s*)(?:"[^"\r\n]*"|'[^'\r\n]*'|[^\s&;,}]+)/gi,
      '$1[redacted]',
    )
    .replace(/(https?:\/\/)[^/\s@]+@/gi, '$1[redacted]@')
    .replace(/\b(?:gh[pousr]_|github_pat_)[\w-]+|(?:bearer|basic)\s+[\w.=+/-]+/gi, '[redacted]')
    .replace(
      /\b(?:fixture-password|fixture-user|acceptance-local-only|acceptance-user|local-acceptance-session|browser-session|gis-test|legacy-browser)\b/g,
      '[redacted]',
    )
    .replace(/(\/api\/(?:[^\s/?]+\/)+)fixture\b/g, '$1[redacted]');
}

const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[ch],
  );
const labels = { passed: '通過', failed: '失敗', timeout: '逾時', not_run: '未執行' };
const seconds = (ms) => ((ms || 0) / 1000).toFixed(3);
const time = (test) => (test.durationMs == null ? '—' : seconds(test.durationMs) + ' s');

function writeReport(dir, report) {
  const { results, environment, mode, error } = report;
  const write = (file, body) => fs.writeFileSync(path.join(dir, file), body + '\n');
  const summary = Object.fromEntries(
    Object.keys(labels).map((s) => [s, results.filter((t) => t.status === s).length]),
  );
  const total = results.length;
  const duration = seconds(Date.parse(report.finishedAt) - Date.parse(report.startedAt));
  const title = '3D Planner · ' + (mode === 'pr' ? 'PR 核心測試' : '完整瀏覽器回歸');
  const stats =
    new Set(results.map((t) => t.id)).size +
    ' 支腳本 · ' +
    total +
    ' 次執行 · ' +
    Object.entries(labels)
      .map(([k, name]) => name + ' ' + summary[k])
      .join(' · ') +
    ' · 通過率 ' +
    ((100 * summary.passed) / total).toFixed(1) +
    '% · ' +
    duration +
    ' s';
  write('environment.json', JSON.stringify(environment, null, 2));
  write('results.json', JSON.stringify({ ...report, summary }, null, 2));

  const cases = results.map((t) => {
    const problem =
      t.status === 'not_run'
        ? '<skipped/>'
        : t.status === 'passed'
          ? ''
          : '<failure type="' +
            t.status +
            '" message="' +
            escape(t.reason) +
            '">' +
            escape([t.log, ...t.screenshots].join('\n')) +
            '</failure>';
    return (
      '  <testcase classname="browser.' +
      t.id +
      '" name="' +
      escape(t.key + ' ' + t.title) +
      '" time="' +
      seconds(t.durationMs) +
      '">' +
      problem +
      '</testcase>'
    );
  });
  write(
    'junit.xml',
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<testsuite name="browser-' +
        mode +
        '" tests="' +
        total +
        '" failures="' +
        (summary.failed + summary.timeout) +
        '" skipped="' +
        summary.not_run +
        '" time="' +
        duration +
        '">',
      ...cases,
      '</testsuite>',
    ].join('\n'),
  );

  const link = (file, label) => (file ? '<a href="' + escape(file) + '">' + label + '</a>' : '');
  const rows = results.map(
    (t) =>
      '<tr><td><b>' +
      escape(t.key) +
      '</b><br>' +
      escape(t.title) +
      '</td><td class="' +
      t.status +
      '">' +
      labels[t.status] +
      '</td><td>' +
      time(t) +
      '</td><td>' +
      link(t.log, '執行紀錄') +
      t.screenshots.map((f, i) => ' ' + link(f, '截圖 ' + (i + 1))).join('') +
      '</td><td>' +
      escape([t.reason, t.evidenceNote].filter(Boolean).join(' ')) +
      '</td></tr>',
  );
  write(
    'index.html',
    [
      '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">',
      '<title>' +
        title +
        '</title><style>body{font:16px/1.6 system-ui;margin:4vw auto;padding:0 4vw;max-width:1180px;color:#193045}h1{font-size:clamp(20px,4vw,30px)}a{color:#075ba4}p{overflow-wrap:anywhere}div{overflow:auto}table{width:100%;border-collapse:collapse;text-align:left}th,td{border-bottom:1px solid #ccd9e0;padding:12px;vertical-align:top}th{background:#eaf1f6}td:nth-child(-n+4){white-space:nowrap}td:last-child{min-width:12em;overflow-wrap:anywhere}.passed{color:#08734c}.failed,.timeout{color:#ad2823}tr:hover{background:#f5fafc}</style>',
      '<h1>' +
        title +
        '</h1><p><b>' +
        stats +
        '</b></p><p>' +
        escape(report.startedAt) +
        ' · ' +
        escape(environment.commit) +
        ' · Mock API</p>',
      error ? '<p class="failed">' + escape(error) + '</p>' : '',
      '<p>' +
        [
          link(report.setupLog, '安裝紀錄'),
          link(report.build?.log, '建置紀錄'),
          link('environment.json', '環境'),
          link('results.json', 'JSON'),
          link('junit.xml', 'JUnit XML'),
        ]
          .filter(Boolean)
          .join(' · ') +
        '</p>',
      '<div><table><thead><tr><th>腳本及情境</th><th>結果</th><th>耗時</th><th>附件</th><th>原因</th></tr></thead><tbody>',
      ...rows,
      '</tbody></table></div></html>',
    ].join('\n'),
  );

  const markdown = [
    '## ' + title,
    '',
    stats,
    '',
    error ? '環境或建置失敗，請查看附件。' : '',
    '| 測試 | 項目 | 結果 | 耗時 | 截圖 |',
    '|---|---|---|---:|---:|',
    ...results.map(
      (t) => '| ' + [t.key, t.title, labels[t.status], time(t), t.screenshots.length].join(' | ') + ' |',
    ),
    '',
    '下載本次執行的 browser-regression 附件，解壓縮後開啟 index.html。',
    '',
  ].join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
  return stats;
}
module.exports = { redact, writeReport };
