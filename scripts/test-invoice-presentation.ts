import assert from "node:assert/strict";
import { presentInvoiceLines, detailedInvoiceGroups } from "../shared/invoice-presentation.js";

const items = [
  {sourceType:"exam",description:"Examen A",quantity:1,unitPrice:7.15,lineTotal:7.15},
  {sourceType:"exam",description:"Examen B",quantity:1,unitPrice:8.25,lineTotal:8.25},
  {sourceType:"pharmacy",description:"Médicament A",quantity:2,unitPrice:3,lineTotal:6,prescriptionNumber:"ORD-1"},
  {sourceType:"pharmacy",description:"Substitution",quantity:1,unitPrice:4,lineTotal:4,prescriptionNumber:"ORD-1"},
  {sourceType:"pharmacy",description:"Médicament C",quantity:1,unitPrice:5,lineTotal:5,prescriptionNumber:"ORD-2"},
  {sourceType:"vitals",description:"Prélèvement",quantity:1,unitPrice:2,lineTotal:2},
  {sourceType:"nursing",description:"Soin",quantity:1,unitPrice:3,lineTotal:3},
];
const snapshot=JSON.stringify(items),grouped=presentInvoiceLines(items,"grouped"),detailed=presentInvoiceLines(items,"detailed");
assert.equal(grouped.length,3);
assert.equal(grouped.find(row=>row.sourceType==="exam")!.lineTotal,15.4);
assert.equal(grouped.find(row=>row.sourceType==="exam")!.quantity,null);
assert.equal(grouped.find(row=>row.sourceType==="pharmacy")!.lineTotal,15);
assert.equal(grouped.find(row=>row.sourceType==="pharmacy")!.prescriptionCount,2);
assert.equal(grouped.find(row=>row.sourceType==="nursing")!.lineTotal,5);
assert.equal(detailed.length,items.length);
assert.deepEqual(detailed.map(row=>row.description),items.map(row=>row.description));
assert.equal(Math.round(grouped.reduce((sum,row)=>sum+row.lineTotal,0)*100),Math.round(detailed.reduce((sum,row)=>sum+row.lineTotal,0)*100));
assert.equal(JSON.stringify(items),snapshot);
const sections=detailedInvoiceGroups(detailed);
assert.equal(sections.find(group=>group.type==="pharmacy")!.items.length,3);
assert.equal(sections.find(group=>group.type==="pharmacy")!.total,15);
assert.equal(sections.find(group=>group.type==="pharmacy")!.items[0].prescriptionNumber,"ORD-1");
assert.equal(sections.find(group=>group.type==="exam")!.total,15.4);
assert.equal(sections.reduce((sum,group)=>sum+group.items.length,0),items.length);
assert.equal(Math.round(sections.reduce((sum,group)=>sum+group.total,0)*100),3540);
assert.equal(detailedInvoiceGroups(presentInvoiceLines([{sourceType:"exam",description:"Pending",quantity:1,unitPrice:0,lineTotal:0,pricingPending:true}],"detailed"))[0].pending,true);
const pending=presentInvoiceLines([...items,{sourceType:"exam",description:"À tarifer",quantity:1,unitPrice:0,lineTotal:0,pricingPending:true}],"grouped");
assert.equal(pending.find(row=>row.sourceType==="exam")!.pricingPending,true);
assert.equal(pending.find(row=>row.sourceType==="exam")!.lineTotal,15.4);
assert.deepEqual(presentInvoiceLines([],"grouped"),[]);
console.log("OK: grouped/detailed totals, laboratory summary, unique prescription count, pending prices and immutable original acts.");
