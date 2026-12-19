import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** One read-only dataset selection for catalog, Vite and course service. No data is copied. */
export function resolveCgvDataPath(appRoot, override = process.env.CGV_DATA_PATH) {
  if (override) return resolve(appRoot, override);
  const local = resolve(appRoot, ".cgv-data.local.json");
  if (existsSync(local)) {
    const config = JSON.parse(readFileSync(local, "utf8"));
    if (typeof config.path !== "string" || !config.path.trim()) throw new Error(".cgv-data.local.json must select an existing cgv-data checkout by path.");
    return resolve(appRoot, config.path);
  }
  return resolve(appRoot, "../cgv-data");
}
