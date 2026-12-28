import {mkdir,readdir,copyFile} from 'node:fs/promises';
const source=new URL('../server/',import.meta.url),target=new URL('../dist-server/server/',import.meta.url);
await mkdir(target,{recursive:true});for(const entry of await readdir(source)){if(entry.endsWith('.sql'))await copyFile(new URL(entry,source),new URL(entry,target));}
