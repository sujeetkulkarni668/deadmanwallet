import { execSync } from "node:child_process";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../..");
execSync("node scripts/sync-shared.mjs", { cwd: root, stdio: "inherit" });
