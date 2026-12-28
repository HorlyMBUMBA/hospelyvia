import 'dotenv/config';
export function readDatabaseConfig(env:NodeJS.ProcessEnv=process.env){
 let url:URL|undefined;if(env.DATABASE_URL){try{url=new URL(env.DATABASE_URL);if(url.protocol!=='mysql:')throw Error();}catch{throw Error('DATABASE_URL doit être une URL MySQL valide.');}}
 let urlUser='',urlPassword='',urlDatabase='';try{if(url){urlUser=decodeURIComponent(url.username);urlPassword=decodeURIComponent(url.password);urlDatabase=decodeURIComponent(url.pathname.slice(1));}}catch{throw Error('Encodage invalide dans DATABASE_URL.');}
 const host=env.MYSQL_HOST??env.DB_HOST??url?.hostname??'127.0.0.1';
 const user=env.MYSQL_USER??env.DB_USER??(urlUser||undefined)??(env.NODE_ENV==='production'?'':'root');
 const database=env.MYSQL_DATABASE??env.DB_NAME??(urlDatabase||undefined)??(env.NODE_ENV==='production'?'':'eclinic_db');
 const port=Number(env.MYSQL_PORT??env.DB_PORT??(url?.port||undefined)??3306);
 if(!Number.isInteger(port)||port<1||port>65535)throw Error('Le port MySQL doit être compris entre 1 et 65535.');
 if(!user||!database)throw Error('Configurez DB_USER et DB_NAME (ou MYSQL_USER et MYSQL_DATABASE) dans les variables du serveur.');
 return {host:['localhost','::1','[::1]'].includes(host)?'127.0.0.1':host,port,user,password:env.MYSQL_PASSWORD??env.DB_PASSWORD??urlPassword,database};
}
export const databaseConfig=readDatabaseConfig();
