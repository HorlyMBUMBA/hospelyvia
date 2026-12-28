export type ReceiptReportRow={id:number;reference:string;date:string;supplierName:string;locationName:string;actor:string|null;lines:number;quantity:number;amount:number;unpriced:number};
export type ReceiptReportClinic={name:string;address:string|null;phone:string|null};
export type ReceiptReport={rows:ReceiptReportRow[];totals:{receipts:number;lines:number;quantity:number;amount:number;unpriced:number};page:number;pageSize:number;clinic:ReceiptReportClinic};
export type ReceiptReportDetail={receipt:Pick<ReceiptReportRow,'id'|'reference'|'date'|'supplierName'|'locationName'|'actor'>;lines:{id:number;productId:number;name:string|null;packaging:string|null;quantity:number;purchasePrice:number|null;amount:number|null;expiresOn:string|null}[];clinic:ReceiptReportClinic};
