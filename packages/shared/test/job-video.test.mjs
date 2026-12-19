import { test } from "node:test";
import assert from "node:assert/strict";
import { jobVideoId, jobVideoUrl } from "../src/job-video.ts";

test("Job videos accept individual YouTube links and discard tracking", () => {
  const id = "z_1VajYrDto";
  for (const link of [jobVideoUrl(id), "https://youtube.com/shorts/" + id + "?si=123",
    "https://youtu.be/" + id, "https://www.youtube.com/watch?v=" + id + "&t=1",
    "https://m.youtube.com/watch?feature=shared&v=" + id]) {
    assert.equal(jobVideoId(" " + link + " "), id);
  }
  for (const link of ["", "https://youtube.com/playlist?list=123", "https://youtube.com.evil.test/shorts/" + id,
    "https://example.com/shorts/" + id, "<iframe>", "https://youtu.be/abc", "youtube.com/shorts/" + id + "0"]) {
    assert.equal(jobVideoId(link), null);
  }
  assert.equal(jobVideoUrl(null), "");
});