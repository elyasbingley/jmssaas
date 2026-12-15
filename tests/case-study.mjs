import { test } from "node:test";
import assert from "node:assert/strict";
import { suggest } from "../apps/desktop/src/lib/caseStudyDraft.ts";

test("private source details never enter the generated text", () => {
  const post = suggest("Blacktown", ["Sam Sample, 123 Main Street, broken tiles $900"], ["Ridge caps 0400000000 example@example.com"]);
  assert.match(post.title, /Blacktown/);
  assert.match(post.body, /roof tiles/);
  assert.match(post.body, /ridge capping/);
  assert.doesNotMatch(JSON.stringify(post), /Sample|Street|900|0400|example/);
  assert.doesNotMatch(post.body.split("## What we did")[1], /ridge/);
});
test("unknown issues do not produce a made-up repair", () => {
  const post = suggest("Mount Druitt", [], ["Call back on Monday"]);
  assert.equal(post.title, "Home maintenance in Mount Druitt");
  assert.doesNotMatch(post.body, /leak|repair|Monday/);
});
