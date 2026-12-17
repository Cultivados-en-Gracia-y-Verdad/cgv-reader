import assert from "node:assert/strict";
import test from "node:test";
import { describeMorph, describeRmac, morphGntToRmac } from "./morph-describe.ts";

test("preserves Robinson second-aorist tags and their person/number", () => {
  for (const code of ["V-2AAS-2P", "V-2AAS-3S", "V-2AAP-NSM"]) {
    assert.equal(morphGntToRmac(code), code);
  }
  assert.equal(describeMorph("V-2AAS-2P"), "Verbo — segundo aoristo, activa, subjuntivo — 2.ª persona plural");
  assert.equal(describeMorph("V-2AAS-3S"), "Verbo — segundo aoristo, activa, subjuntivo — 3.ª persona singular");
  assert.equal(describeRmac("V-2AAP-NSM"), "Verbo — segundo aoristo, activa, participio — nominativo, singular, masculino");
});

test("distinguishes a packed MorphGNT person digit from a Robinson second tense form", () => {
  assert.equal(morphGntToRmac("V-2AAS-P--"), "V-AAS-2P");
  assert.equal(describeMorph("V-2AAS-P--"), "Verbo — aoristo, activa, subjuntivo — 2.ª persona plural");
  assert.equal(morphGntToRmac("V-3AAS-S--"), "V-AAS-3S");
  assert.equal(describeMorph("V-3AAS-S--"), "Verbo — aoristo, activa, subjuntivo — 3.ª persona singular");
});

test("retains ordinary verb and vocative descriptions", () => {
  assert.equal(describeMorph("N-VPN"), "Sustantivo — vocativo, plural, neutro");
  assert.equal(describeMorph("V-PAI-1S"), "Verbo — presente, activa, indicativo — 1.ª persona singular");
  assert.equal(describeMorph("V-PAI-3S"), "Verbo — presente, activa, indicativo — 3.ª persona singular");
});

test("recognizes Robinson perfect and pluperfect spellings including second forms", () => {
  for (const code of ["V-RAI-3S", "V-LAI-3S", "V-2RAI-3S", "V-2LAI-3S"]) {
    assert.equal(morphGntToRmac(code), code);
  }
  assert.equal(describeMorph("V-RAI-3S"), "Verbo — perfecto, activa, indicativo — 3.ª persona singular");
  assert.equal(describeMorph("V-2RAI-3S"), "Verbo — segundo perfecto, activa, indicativo — 3.ª persona singular");
  assert.equal(describeMorph("V-2LAI-3S"), "Verbo — segundo pluscuamperfecto, activa, indicativo — 3.ª persona singular");
});

test("retains Robinson deponent voice labels instead of treating them as packed codes", () => {
  for (const code of ["V-PDI-3S", "V-POI-3S", "V-PNI-3S", "V-PQI-3S"]) {
    assert.equal(morphGntToRmac(code), code);
  }
  assert.equal(describeMorph("V-PDI-3S"), "Verbo — presente, media deponente, indicativo — 3.ª persona singular");
  assert.equal(describeMorph("V-POI-3S"), "Verbo — presente, pasiva deponente, indicativo — 3.ª persona singular");
  assert.equal(describeMorph("V-PNI-3S"), "Verbo — presente, media/pasiva deponente, indicativo — 3.ª persona singular");
});
