import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
const root = git("rev-parse", "--show-toplevel").trim();
process.chdir(root);
const trackedStatus = () => git("status", "--porcelain", "--untracked-files=no");
if (trackedStatus().trim()) {
  console.error("Tracked changes exist. Commit or back them up before normalizing. No files changed.");
  process.exit(1);
}

const apply = process.argv.includes("--apply");
const candidates = [];
for (const entry of git("ls-files", "--eol", "-z").split("\0").filter(Boolean)) {
  const separator = entry.indexOf("\t");
  if (separator < 0) continue;
  const meta = entry.slice(0, separator);
  if (!/^i\/lf\s+w\/(?:crlf|mixed)\s+attr\/.*\beol=lf\b/.test(meta)) continue;
  const path = entry.slice(separator + 1);
  const absolute = resolve(root, path);
  if (!lstatSync(absolute).isFile()) continue;
  const original = readFileSync(absolute);
  const normalized = Buffer.from(original.toString("latin1").replace(/\r\n/g, "\n"), "latin1");
  if (original.equals(normalized)) continue;
  // Ensure the normalized bytes exactly match the staged blob before writing.
  const stagedHash = git("rev-parse", ":" + path).trim();
  const actualHash = execFileSync("git", ["hash-object", "--stdin"], { input: normalized, encoding: "utf8" }).trim();
  if (actualHash !== stagedHash) {
    console.error("Refusing to overwrite a file with unexpected contents: " + path);
    process.exit(1);
  }
  candidates.push({ path, absolute, original, normalized });
}
console.log("Tracked LF files needing normalization: " + candidates.length);
if (!apply) {
  console.log("Dry run only. Run with --apply to normalize these files.");
  process.exit(0);
}
for (const file of candidates) {
  if (!readFileSync(file.absolute).equals(file.original)) {
    throw new Error("File changed during normalization: " + file.path);
  }
  writeFileSync(file.absolute, file.normalized);
}
if (trackedStatus().trim()) throw new Error("Unexpected tracked changes after normalization; inspect git status.");
console.log("Normalized " + candidates.length + " tracked files. Untracked files were not touched.");
