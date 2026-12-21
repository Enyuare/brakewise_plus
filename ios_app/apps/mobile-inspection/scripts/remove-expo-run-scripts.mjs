import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const packageJsonPath = resolve(scriptsDir, "..", "package.json");
const packageJson = JSON.parse(readFileSync(packageJsonPath, "utf8"));

delete packageJson.scripts?.android;
delete packageJson.scripts?.ios;

writeFileSync(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`);
