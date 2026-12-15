import test from "node:test";
import assert from "node:assert/strict";
import { webSize } from "../apps/desktop/src/lib/webPhoto.ts";

test("web sizing preserves aspect ratio and never enlarges a photo", () => {
  assert.deepEqual(webSize(3072, 4080), [1205, 1600]);
  assert.deepEqual(webSize(4080, 3072), [1600, 1205]);
  assert.deepEqual(webSize(360, 240), [360, 240]);
  assert.deepEqual(webSize(2400, 2400, 960), [960, 960]);
});
