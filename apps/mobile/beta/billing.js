const { key, local } = require("./schedule");
const { loadHome } = require("./homeLayout");
const blank = () => ({ description: "", qty: "1", price: "", gst: true });
function draft(job, kind) {
  return { job, kind, lines: [blank()], notes: "", date: "" };
}
function number(kind, id) {
  return "B-" + (kind === "quote" ? "Q" : "INV") + String(id).padStart(3, "0");
}
const {
  calculateDocumentTotals,
  lineItemSubtotalCents,
  formatCentsAsAud,
  computeItemizedLinePricing,
  computeLineItemUnitPriceCents,
} = require("./shared");
const money = formatCentsAsAud;
function scaled(text) {
  const value = String(text).trim();
  if (!/^(?:\d{1,8}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}
// Accept the simple draft format from 1.11 without rewriting stored originals.
function asLine(item, i) {
  if (item.quantity !== undefined) return item;
  const qty = scaled(item.qty),
    price = scaled(item.price);
  if (!qty || price === null || typeof item.gst !== "boolean")
    throw Error("Check item " + (i + 1) + ".");
  return {
    description: item.description,
    quantity: qty / 100,
    unit_price_cents: price,
    material_cost_cents: price,
    labour_rate_cents: 0,
    labour_hours: 0,
    markup_percent: 0,
    gst_applicable: item.gst,
    sort_order: i,
  };
}
function totals(lines) {
  if (!lines.length) throw Error("Add a line item.");
  const items = lines.map(asLine);
  const values = calculateDocumentTotals(items);
  if (!Number.isSafeInteger(values.total_cents)) throw Error("Check amounts.");
  return {
    subtotal: values.subtotal_cents,
    gst: values.gst_cents,
    total: values.total_cents,
    amounts: items.map(lineItemSubtotalCents),
  };
}
function validate(doc) {
  if (!["quote", "invoice"].includes(doc.kind))
    throw Error("Unknown document.");
  if (
    doc.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(doc.date) || key(local(doc.date)) !== doc.date)
  )
    throw Error("Enter a valid date or leave it blank.");
  const values = totals(doc.lines);
  doc.lines.map(asLine).forEach((item, i) => {
    const expected =
      item.pricing_model === "itemized"
        ? computeItemizedLinePricing(item).unitPriceCents
        : computeLineItemUnitPriceCents(item);
    if (
      !(item.quantity > 0) ||
      !Number.isFinite(item.quantity) ||
      !Number.isSafeInteger(expected) ||
      expected !== item.unit_price_cents ||
      expected < 0
    )
      throw Error("Check quantity and pricing on item " + (i + 1) + ".");
  });
  const empty = doc.lines.findIndex((l) => !l.description.trim());
  if (empty >= 0) throw Error("Describe item " + (empty + 1) + ".");
  return values;
}
async function initBilling(db) {
  await db.execute(`CREATE TABLE IF NOT EXISTS beta_documents(
 id INTEGER PRIMARY KEY AUTOINCREMENT, job TEXT NOT NULL REFERENCES beta_jobs(id),
 kind TEXT NOT NULL CHECK(kind IN ('quote','invoice')),lines TEXT NOT NULL,
 notes TEXT NOT NULL,date TEXT NOT NULL,created TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,
 source INTEGER UNIQUE REFERENCES beta_documents(id),CHECK(source IS NULL OR kind='invoice'))`);
}
async function owner(db) {
  if ((await loadHome(db)).layout.role !== "Owner")
    throw Error("Owner preview required.");
}
async function documents(db, job) {
  await owner(db);
  const rows = await db.getAll(
    `SELECT d.*,i.id AS invoice FROM beta_documents d LEFT JOIN beta_documents i ON i.source=d.id AND i.job=d.job WHERE d.job=? ORDER BY d.id DESC`,
    [job],
  );
  return rows.map((row) => ({ ...row, lines: JSON.parse(row.lines) }));
}
async function saveDocument(db, job, doc) {
  await owner(db);
  if (doc.job !== job) throw Error("Different job.");
  validate(doc);
  const fields = [JSON.stringify(doc.lines), doc.notes, doc.date];
  const result =
    doc.id == null
      ? await db.execute(
          "INSERT INTO beta_documents(lines,notes,date,job,kind,created) SELECT ?,?,?,id,?,? FROM beta_jobs WHERE id=?",
          [...fields, doc.kind, key(), job],
        )
      : await db.execute(
          `UPDATE beta_documents SET lines=?,notes=?,date=?,revision=revision+1 WHERE id=? AND job=? AND kind=? AND revision=? AND NOT EXISTS(SELECT 1 FROM beta_documents WHERE source=?)`,
          [...fields, doc.id, job, doc.kind, doc.revision, doc.id],
        );
  if (result.changes !== 1) throw Error("Draft unavailable.");
  return doc.id ?? result.lastInsertRowId ?? result.lastInsertRowid;
}
async function convert(db, job, doc) {
  await owner(db);
  const result = await db.execute(
    `INSERT INTO beta_documents(job,kind,lines,notes,date,created,source)
 SELECT job,'invoice',lines,notes,'',?,id FROM beta_documents WHERE id=? AND job=? AND kind='quote' AND revision=? AND NOT EXISTS(SELECT 1 FROM beta_documents WHERE source=?)`,
    [key(), doc.id, job, doc.revision, doc.id],
  );
  if (result.changes !== 1)
    throw Error("Quote unavailable or already converted.");
  return result.lastInsertRowId ?? result.lastInsertRowid;
}
module.exports = {
  blank,
  draft,
  number,
  money,
  asLine,
  totals,
  validate,
  initBilling,
  documents,
  saveDocument,
  convert,
};
