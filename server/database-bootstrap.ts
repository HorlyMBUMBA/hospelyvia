import type {Connection} from 'mysql2/promise';
export function schemaWithoutDatabaseSelection(schema:string){
 const body=schema.replace(/^\s*CREATE DATABASE\b[\s\S]*?;\s*USE\s+[^;]+;\s*/i,'');
 if(body===schema)throw Error('En-tête SQL inattendu : initialisation interrompue pour protéger la base cible.');return body;
}
export async function selectConfiguredDatabase(c:Connection,name:string,production:boolean){
 try{await c.query('USE ??',[name]);}catch(error){
  if((error as {code?:string}).code!=='ER_BAD_DB_ERROR')throw error;
  if(production)throw Error('La base configurée doit être créée dans Hostinger avant de lancer les migrations.');
  await c.query('CREATE DATABASE ?? CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci',[name]);await c.query('USE ??',[name]);
 }
}
