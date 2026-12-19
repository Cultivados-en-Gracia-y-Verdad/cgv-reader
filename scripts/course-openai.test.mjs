import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { execFileSync } from "node:child_process";

test("the translation adapter reuses its private connection without exposing keys or modifying project files", async t => {
  const directory = await mkdtemp(join(tmpdir(), "cgv-api-adapter-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const project = join(directory, "translation"), pipeline = join(project, "tools/pipeline");
  await mkdir(pipeline, { recursive: true });
  const files = {
    "env_load.py": "import os\nos.environ['OPENAI_API_KEY']='synthetic-secret-never-a-real-key'\nos.environ['LBF_GPT_MODEL']='old-exploratory-model'\n",
    "usage_lib.py": "MODEL_RATES={'gpt-fixture':{'input':2,'cached':0.1,'output':10}}\ndef call_cost(u): return 0.01\n",
    "draft_lib.py": "import os\nTEAM_DRAFT_MODEL='gpt-fixture'\nTEAM_DRAFT_REASONING='low'\nTEAM_DRAFT_MODEL_REVIEWED_ON='synthetic-test'\nclass OpenAIResponseError(RuntimeError): pass\ndef call_openai(system,user,*,max_completion_tokens):\n return {'model':os.environ['LBF_GPT_MODEL'],'reasoning':os.environ['LBF_GPT_REASONING'],'limit':max_completion_tokens}, {'provider':'openai','model':os.environ['LBF_GPT_MODEL'],'input':10,'output':2}\n"
  };
  for (const [name, value] of Object.entries(files)) await writeFile(join(pipeline, name), value);
  const adapter = resolve("scripts/course-openai.py");
  const inspect = execFileSync("python3", [adapter, "--project", project, "--inspect"], { encoding: "utf8" });
  assert.ok(!inspect.includes("synthetic-secret"));
  assert.equal(JSON.parse(inspect).model, "gpt-fixture"); assert.equal(JSON.parse(inspect).configured, true);
  const request = join(directory, "request.json");
  await writeFile(request, JSON.stringify({ model: "gpt-fixture", reasoning: "low", maxCompletionTokens: 12000, system: "Synthetic JSON instructions", user: "Synthetic evidence" }));
  const response = execFileSync("python3", [adapter, "--project", project, "--request", request], { encoding: "utf8" });
  assert.ok(!response.includes("synthetic-secret"));
  const value = JSON.parse(response); assert.equal(value.ok, true);
  assert.deepEqual(value.value, { model: "gpt-fixture", reasoning: "low", limit: 12000 });
  assert.equal(value.usage.usd, .01);
  assert.deepEqual((await readdir(pipeline)).sort(), Object.keys(files).sort());
  for (const [name, content] of Object.entries(files)) assert.equal(await readFile(join(pipeline, name), "utf8"), content);
});
