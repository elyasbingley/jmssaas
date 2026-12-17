// Fictional data for the original JMS picker, roster and bundle controls.
const tile = {
  id: "tile",
  description: "Roof tile replacement",
  unit: "ea",
  labour_rate_cents: 11000,
  labour_hours: 0.5,
  material_cost_cents: 1200,
  markup_percent: 15,
  gst_applicable: true,
};
const ridge = {
  ...tile,
  id: "ridge",
  description: "Ridge pointing",
  pricing_model: "itemized",
  quantity: 10,
  unit: "lm",
  material_cost_cents: 0,
  labour_hours: 0,
  material_margin_percent: 20,
};
const tables = {
  labour_cost_entries: [
    { id: "crew1", name: "Sample roofer", hourly_rate_cents: 5200 },
    { id: "crew2", name: "Sample apprentice", hourly_rate_cents: 3000 },
  ],
  price_book_items: [ridge, tile],
  price_book_item_variations: [
    {
      ...tile,
      id: "high",
      price_book_item_id: "tile",
      name: "Difficult access",
      labour_hours: 1,
    },
  ],
  price_book_item_crew: [
    {
      price_book_item_id: "ridge",
      worker_name: "Sample roofer",
      cost_rate_cents: 5200,
      charge_out_rate_cents: 11000,
      hours: 3,
      sort_order: 0,
    },
  ],
  price_book_item_materials: [
    {
      price_book_item_id: "ridge",
      description: "Pointing compound",
      unit_cost_cents: 7500,
      quantity: 1,
      sort_order: 0,
    },
  ],
  line_item_bundles: [{ id: "roof", name: "Sample roof repairs" }],
  line_item_bundle_items: [tile, ridge].map((item, i) => ({
    bundle_id: "roof",
    sort_order: i,
    quantity: 1,
    price_book_item_id: item.id,
    price_book_items: item,
  })),
};
function from(table) {
  let rows = tables[table] || [];
  return {
    select() {
      return this;
    },
    order() {
      return this;
    },
    eq(k, v) {
      rows = rows.filter((r) => r[k] === v);
      return this;
    },
    ilike(k, v) {
      rows = rows.filter((r) =>
        r[k].toLowerCase().includes(v.slice(1, -1).toLowerCase()),
      );
      return this;
    },
    limit(n) {
      rows = rows.slice(0, n);
      return this;
    },
    maybeSingle() {
      return Promise.resolve({ data: rows[0] ?? null, error: null });
    },
    then(ok, fail) {
      return Promise.resolve({ data: rows, error: null }).then(ok, fail);
    },
  };
}
exports.supabase = {
  from,
  get storage() {
    return require("./localImages").storage;
  },
};
