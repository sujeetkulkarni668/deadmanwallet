// Offline syntax check for TypeScript files (no type checking, no dependencies).
// Strips types with Node's built-in transformer, then asks V8 to parse the result as an ES module.
// `node --check file.ts` is NOT a valid substitute: it exits 0 even on a syntax error.
//   node scripts/check-syntax.mjs backend/src backend/tests
import { stripTypeScriptTypes } from "node:module";
import { readdirSync, readFileSync, statSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

function* walk(p) {
  if (statSync(p).isFile()) { yield p; return; }
  for (const e of readdirSync(p, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name === "dist") continue;
    yield* walk(join(p, e.name));
  }
}

const roots = process.argv.slice(2);
const tmp = mkdtempSync(join(tmpdir(), "syntax-"));
let checked = 0, failed = 0, skipped = 0;
for (const root of roots) {
  for (const file of walk(root)) {
    const ext = extname(file);
    if (ext !== ".ts" || file.endsWith(".d.ts")) { if (ext === ".tsx") skipped++; continue; }
    try {
      const js = stripTypeScriptTypes(readFileSync(file, "utf8"), { mode: "transform" });
      const out = join(tmp, `check-${checked}.mjs`);
      writeFileSync(out, js);
      const r = spawnSync(process.execPath, ["--check", out], { encoding: "utf8" });
      if (r.status !== 0) throw new Error(r.stderr.split("\n").slice(0, 4).join(" | "));
    } catch (e) {
      failed++;
      console.error(`SYNTAX ERROR ${file}: ${String(e.message).split("\n")[0]}`);
    }
    checked++;
  }
}
rmSync(tmp, { recursive: true, force: true });
console.log(`${checked} .ts files checked, ${failed} with syntax errors${skipped ? `, ${skipped} .tsx files not checked (JSX unsupported by this tool)` : ""}`);
process.exit(failed ? 1 : 0);
