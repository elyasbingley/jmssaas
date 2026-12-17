// All operations are local. An edit and its history entry commit as one SQLite statement.
async function initVersions(db) {
  await db.execute(`CREATE TABLE IF NOT EXISTS beta_note_versions (
    note_id INTEGER NOT NULL REFERENCES beta_notes(id),
    revision INTEGER NOT NULL CHECK(revision>0),
    body TEXT NOT NULL CHECK(length(trim(body))>0),
    saved_at TEXT,
    restored_from INTEGER,
    PRIMARY KEY(note_id,revision)
  )`);
  // Pre-1.4 notes had no timestamp. Never invent a creation date for them.
  await db.execute(`INSERT INTO beta_note_versions(note_id,revision,body)
    SELECT id,1,body FROM beta_notes n WHERE NOT EXISTS
      (SELECT 1 FROM beta_note_versions v WHERE v.note_id=n.id)`);
  await db.execute(`CREATE TRIGGER IF NOT EXISTS beta_note_first
    AFTER INSERT ON beta_notes BEGIN
    INSERT INTO beta_note_versions(note_id,revision,body,saved_at)
    VALUES(NEW.id,1,NEW.body,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
  END`);
  await db.execute(`CREATE TRIGGER IF NOT EXISTS beta_note_current
    AFTER INSERT ON beta_note_versions WHEN NEW.revision>1 BEGIN
    UPDATE beta_notes SET body=NEW.body WHERE id=NEW.note_id;
  END`);
}
function allNotes(db) {
  return db.getAll(`SELECT n.*,v.revision,v.saved_at,v.restored_from
    FROM beta_notes n JOIN beta_note_versions v ON v.note_id=n.id
    WHERE v.revision=(SELECT MAX(revision) FROM beta_note_versions WHERE note_id=n.id)
    ORDER BY n.id DESC`);
}
function noteHistory(db, job, id) {
  return db.getAll(
    `SELECT v.* FROM beta_note_versions v JOIN beta_notes n ON n.id=v.note_id
    WHERE n.job=? AND n.id=? ORDER BY v.revision DESC`,
    [job, id],
  );
}
function matchingNotes(db, job, query) {
  return db.getAll(
    `SELECT DISTINCT n.id FROM beta_notes n JOIN beta_note_versions v ON n.id=v.note_id
    WHERE n.job=? AND instr(lower(v.body),lower(?))>0`,
    [job, query.trim()],
  );
}
async function revise(db, job, id, expected, { body, restore }) {
  if (!Number.isSafeInteger(expected) || expected < 1)
    throw Error("Invalid revision");
  if (restore != null) {
    if (!Number.isSafeInteger(restore) || restore < 1 || restore >= expected)
      throw Error("Invalid source");
  } else if (typeof body !== "string" || !body.trim() || body.length > 4000)
    throw Error("Invalid text");
  // Read restored text from the same note. A stale editor cannot replace a newer revision.
  const result = await db.execute(
    `INSERT INTO beta_note_versions(note_id,revision,body,saved_at,restored_from)
    SELECT n.id, ?, COALESCE(source.body,?), strftime('%Y-%m-%dT%H:%M:%fZ','now'), ?
    FROM beta_notes n LEFT JOIN beta_note_versions source ON source.note_id=n.id AND source.revision=?
    WHERE n.id=? AND n.job=? AND ?=(SELECT MAX(revision) FROM beta_note_versions WHERE note_id=n.id)
      AND (? IS NULL OR source.note_id IS NOT NULL) AND n.body<>COALESCE(source.body,?)`,
    [
      expected + 1,
      body?.trim() ?? null,
      restore ?? null,
      restore ?? null,
      id,
      job,
      expected,
      restore ?? null,
      body?.trim() ?? null,
    ],
  );
  if (result.changes !== 1) throw Error("No change or stale revision");
}
module.exports = { initVersions, allNotes, noteHistory, matchingNotes, revise };
