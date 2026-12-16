import test from "node:test";
import assert from "node:assert/strict";
import { adaptDraft } from "../apps/desktop/src/lib/adaptCaseStudy.ts";

const source = {
  title: "Roof repair", description: "Summary",
  body: "Start\n\n[[photo:2]]\n\nMiddle\n\n[[photo:3]]\n\nEnd",
  photos: ["a","b","c"].map(id => ({job_file_id:id,alt:"Photo "+id}))
};
test("remaps by photo ID, preserves manual captions and never adds another photo", () => {
  const patch = adaptDraft(source,[{id:"c",alt:"Manual"},{id:"b",alt:""}]);
  assert.equal(patch.body,"Start\n\n[[photo:2]]\n\nMiddle\n\nEnd");
  assert.deepEqual(patch.photos,[{id:"c",alt:"Manual"},{id:"b",alt:"Photo b"}]);
  assert.equal(adaptDraft(source,[{id:"a",alt:""},{id:"c",alt:""}]).body,"Start\n\nMiddle\n\n[[photo:2]]\n\nEnd");
});
test("a text-only import never opts photos in or changes the service or suburb", () => {
  const patch = adaptDraft(source,[]);
  assert.deepEqual(patch,{title:source.title,description:source.description,body:"Start\n\nMiddle\n\nEnd",photos:[]});
});
