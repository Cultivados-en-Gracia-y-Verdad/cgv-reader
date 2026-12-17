import { realpathSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const application = fileURLToPath(new URL("..", import.meta.url));
const allowed = [resolve(application, "../curriculo"), realpathSync("/tmp")];

/** Stage artifacts in /tmp or the curriculum product repository only. */
export function assertCurriculumOutput(path) {
  const output = resolve(path);
  const canonical = output.startsWith(`/tmp${sep}`) ? output.replace(/^\/tmp\//, `${realpathSync("/tmp")}/`) : output;
  if (!allowed.some(root => {
    const child = relative(root, canonical);
    return child && !isAbsolute(child) && child !== ".." && !child.startsWith(`..${sep}`);
  })) throw new Error("Curriculum artifacts may be written only to curriculo or temporary staging; application and canonical data repositories are read-only.");
  return output;
}
