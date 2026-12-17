const {computeLineItemUnitPriceCents,computeItemizedLinePricing,lineItemLabourCostCents,lineItemMaterialCostCents}=require("./shared");
const {asLine,totals}=require("./billing");
const {put}=require("./field");

function unitPrice(row){
 return row.pricing_model==="itemized"?computeItemizedLinePricing(row).unitPriceCents:computeLineItemUnitPriceCents(row);
}
function validatePrice(row){
 if(!row.description?.trim()||row.price_book_item_id&&!row.name?.trim())return "Enter a name and description.";
 if(row.pricing_model==="itemized"&&!(Number(row.quantity)>0))return "Enter a positive benchmark quantity.";
 if((row.crew||[]).some(c=>!c.worker_name?.trim())||(row.materials||[]).some(m=>!m.description?.trim()))return "Name each worker and material.";
 const price=unitPrice(row);
 if(!Number.isSafeInteger(price)||price<0)return "Check the price and quantities.";
 return "";
}
function updateBook(book,item,remove=false){
 const variation=!!item.price_book_item_id;
 if(!remove&&validatePrice(item))throw Error("Invalid price");
 const items=book.items.filter(x=>x.id!==item.id);
 const variants=book.variants.filter(x=>x.id!==item.id&&!(remove&&!variation&&x.price_book_item_id===item.id));
 if(!remove)(variation?variants:items).push({...item,quantity:Number(item.quantity)||1});
 return {...book,items,variants};
}
function stockSeed(){
 return {locations:["Warehouse","Ute 1"],categories:["Materials","Tools"],suppliers:["Sample supplier"],subcategories:[{category:"Materials",name:"Roofing"}],
 items:[{id:"tile",name:"Concrete roof tile",category:"Materials",sub:"Roofing",supplier:"Sample supplier",threshold:5,ideal:20,levels:{Warehouse:12,"Ute 1":3}},
 {id:"point",name:"Pointing compound",category:"Materials",sub:"Roofing",supplier:"Sample supplier",threshold:2,ideal:6,levels:{Warehouse:2,"Ute 1":0}}]};
}
function adjust(stock,location,id,delta){
 if(!stock.locations.includes(location)||!stock.items.some(x=>x.id===id)||!Number.isInteger(delta))throw Error("Unknown stock");
 return {...stock,items:stock.items.map(x=>x.id!==id?x:{...x,levels:{...x.levels,[location]:Math.max(0,(x.levels[location]??0)+delta)}})};
}
function lowStock(stock,supplier=""){
 return stock.items.filter(x=>!supplier||x.supplier===supplier).flatMap(x=>Object.entries(x.levels)
  .filter(([,n])=>n<=x.threshold).map(([location,quantity])=>({...x,location,quantity,order:Math.max(0,x.ideal-quantity)}))).sort((a,b)=>a.quantity-b.quantity);
}
function costing(docs,rate=0){
 const converted=new Set(docs.filter(x=>x.kind==="invoice").map(x=>x.source).filter(Boolean));
 const counted=docs.filter(d=>d.kind==="invoice"?d.status!=="void":!d.invoice&&!converted.has(d.id));
 let labour=0,materials=0,charged=0,net=0;
 for(const doc of counted){
   const amount=totals(doc.lines);
   charged+=amount.total;net+=amount.subtotal;
   for(const line of doc.lines.map(asLine)){
     labour+=lineItemLabourCostCents(line,rate);
     materials+=lineItemMaterialCostCents(line);
   }
 }
 const margin=net-labour-materials;
 return {labour,materials,charged,net,margin,percent:net?100*margin/net:0,counted:counted.map(x=>x.id)};
}
async function saveStock(db,stock){
 await put(db,"inventory16",stock);
}
module.exports={unitPrice,validatePrice,updateBook,stockSeed,adjust,lowStock,costing,saveStock};
