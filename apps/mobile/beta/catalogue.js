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
const bundleRows=tables.line_item_bundle_items;
function initialBook(){
 return {categories:["Roof repairs","Roof plumbing"],items:[
  {...ridge,category:"Roof repairs",crew:tables.price_book_item_crew.filter(x=>x.price_book_item_id==="ridge"),materials:tables.price_book_item_materials.filter(x=>x.price_book_item_id==="ridge")},
  {...tile,category:"Roof repairs",pricing_model:"legacy",quantity:1},
 ],variants:[{...tile,id:"high",price_book_item_id:"tile",name:"Difficult access",labour_hours:1,quantity:1,pricing_model:"legacy"}]};
}
const seed=initialBook();
function loadBook(book=seed){
 tables.price_book_items=book.items;
 tables.price_book_item_variations=book.variants;
 for(const part of ["crew","materials"]){
  tables["price_book_item_"+part]=book.items.flatMap(i=>(i[part]||[]).map((x,n)=>({...x,price_book_item_id:i.id,sort_order:n})));
  tables["price_book_item_variation_"+part]=book.variants.flatMap(i=>(i[part]||[]).map((x,n)=>({...x,price_book_item_variation_id:i.id,sort_order:n})));
 }
 tables.line_item_bundle_items=bundleRows.map(r=>({...r,price_book_items:book.items.find(i=>i.id===r.price_book_item_id)})).filter(r=>r.price_book_items);
 tables.line_item_bundles=tables.line_item_bundle_items.length?[{id:"roof",name:"Sample roof repairs"}]:[];
}
exports.loadBook=loadBook;
exports.seedBook=()=>JSON.parse(JSON.stringify(seed));
loadBook();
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
