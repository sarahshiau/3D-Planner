#!/usr/bin/env node
/**
 * Safely remove console.log calls from TypeScript source files using the TS AST.
 * Preserves console.warn, console.error, console.debug, console.info, and commented code.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC_DIR = path.join(ROOT, 'src');

function walkTsFiles(dir, files = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkTsFiles(full, files);
    } else if (entry.isFile() && entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) {
      files.push(full);
    }
  }
  return files;
}

function isConsoleLogCall(node) {
  if (!ts.isCallExpression(node)) return false;
  const { expression } = node;
  if (!ts.isPropertyAccessExpression(expression)) return false;
  const obj = expression.expression;
  return ts.isIdentifier(obj) && obj.text === 'console' && expression.name.text === 'log';
}

function getLineEndPosition(sourceFile, pos) {
  const text = sourceFile.getFullText();
  let i = pos;
  while (i < text.length && text[i] !== '\n') i++;
  return i < text.length ? i + 1 : i;
}

function getRemovableStatement(callExpr) {
  const exprStmt = callExpr.parent;
  if (!ts.isExpressionStatement(exprStmt) || exprStmt.expression !== callExpr) {
    return null;
  }

  if (ts.isIfStatement(exprStmt.parent)) {
    return exprStmt.parent;
  }

  if (
    ts.isBlock(exprStmt.parent) &&
    ts.isIfStatement(exprStmt.parent.parent) &&
    exprStmt.parent.parent.thenStatement === exprStmt.parent &&
    exprStmt.parent.statements.length === 1
  ) {
    return exprStmt.parent.parent;
  }

  if (
    ts.isBlock(exprStmt.parent) ||
    ts.isSourceFile(exprStmt.parent) ||
    ts.isCaseClause(exprStmt.parent) ||
    ts.isDefaultClause(exprStmt.parent)
  ) {
    return exprStmt;
  }

  return null;
}

function dedupeRemovals(ranges) {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const result = [];

  for (const range of sorted) {
    const contained = result.some(
      (outer) => range.start >= outer.start && range.end <= outer.end,
    );
    if (!contained) {
      result.push(range);
    }
  }

  return result;
}

function removeConsoleLogsFromFile(filePath) {
  const original = fs.readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(
    filePath,
    original,
    ts.ScriptTarget.Latest,
    true,
    filePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  const removals = [];

  function visit(node) {
    if (isConsoleLogCall(node)) {
      const stmt = getRemovableStatement(node);
      if (stmt) {
        const start = stmt.getStart(sourceFile);
        const end = getLineEndPosition(sourceFile, stmt.end);
        removals.push({ start, end });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);

  const uniqueRemovals = dedupeRemovals(removals);
  if (uniqueRemovals.length === 0) {
    return { filePath, removed: 0, changed: false };
  }

  uniqueRemovals.sort((a, b) => b.start - a.start);
  let updated = original;
  for (const { start, end } of uniqueRemovals) {
    updated = updated.slice(0, start) + updated.slice(end);
  }

  updated = updated.replace(/\n{4,}/g, '\n\n\n');

  if (updated !== original) {
    fs.writeFileSync(filePath, updated, 'utf8');
  }

  return { filePath, removed: uniqueRemovals.length, changed: updated !== original };
}

const files = walkTsFiles(SRC_DIR);
const results = files.map(removeConsoleLogsFromFile);
const changed = results.filter((r) => r.changed);
const totalRemoved = changed.reduce((sum, r) => sum + r.removed, 0);

console.log(`Processed ${files.length} files`);
console.log(`Modified ${changed.length} files`);
console.log(`Removed ${totalRemoved} console.log statement(s)`);

if (changed.length > 0) {
  console.log('\nTop files by removals:');
  changed
    .sort((a, b) => b.removed - a.removed)
    .slice(0, 15)
    .forEach((r) => {
      console.log(`  ${path.relative(ROOT, r.filePath)}: ${r.removed}`);
    });
}
