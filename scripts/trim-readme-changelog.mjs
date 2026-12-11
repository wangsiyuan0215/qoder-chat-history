#!/usr/bin/env node
/**
 * Cap README ## 更新记录 to the newest N version sections (### …).
 * Used before vsce package so Marketplace description stays short.
 * Repo README may keep full history; this mutates the file in place.
 *
 * Usage: node scripts/trim-readme-changelog.mjs [path] [maxVersions]
 */
import fs from "node:fs";

const path = process.argv[2] || "README.md";
const maxVersions = Number(process.argv[3] || 4);

export const trimChangelog = (text, max = 4) => {
  const marker = "## 更新记录";
  const idx = text.indexOf(marker);
  if (idx < 0) return text;

  const head = text.slice(0, idx);
  const lines = text.slice(idx).split("\n");
  let versions = 0;
  const out = [];

  for (const line of lines) {
    // Version headings look like: ### 1.3.20 — 2026-12-11
    if (/^### \d+\.\d+/.test(line)) {
      versions += 1;
      if (versions > max) break;
    }
    out.push(line);
  }

  return head + out.join("\n").replace(/\s*$/, "\n");
};

const selfCheck = () => {
  const sample = [
    "# T",
    "",
    "## 更新记录",
    "",
    "### 1.0.4 — a",
    "",
    "x",
    "",
    "### 1.0.3 — b",
    "",
    "### 1.0.2 — c",
    "",
    "### 1.0.1 — d",
    "",
    "### 1.0.0 — e",
    "",
  ].join("\n");
  const got = trimChangelog(sample, 4);
  if ((got.match(/^### /gm) || []).length !== 4) {
    throw new Error("expected 4 version headings");
  }
  if (got.includes("1.0.0")) throw new Error("oldest should be dropped");
  if (!got.includes("1.0.4") || !got.includes("1.0.1")) {
    throw new Error("newest four should remain");
  }
  console.log("trim-readme-changelog: ok");
};

if (process.argv.includes("--self-check")) {
  selfCheck();
} else {
  const text = fs.readFileSync(path, "utf8");
  fs.writeFileSync(path, trimChangelog(text, maxVersions));
}
