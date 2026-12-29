import 'dotenv/config';
import assert from 'node:assert/strict';
import mysql from 'mysql2/promise';
import {randomBytes} from 'node:crypto';
import {databaseConfig} from '../dist-server/server/database-config.js';
import {appointmentDoctors} from '../dist-server/server/appointment-directory.js';
import {appointmentServiceChoices,appointmentServiceKey} from '../shared/appointment-services.ts';
const database='appointment_services_test_'+randomBytes(6).toString('hex');
const c=await mysql.createConnection({host:databaseConfig.host,port:databaseConfig.port,user:databaseConfig.user,password:databaseConfig.password});
try {
 await c.query('CREATE DATABASE ??',[database]);await c.query('USE ??',[database]);
 await c.query('CREATE TABLE specialite(idSpec INT PRIMARY KEY,clinic_id INT,libelle_spec VARCHAR(100))');
 await c.query('CREATE TABLE medecin(idmed INT PRIMARY KEY,idspec INT,noms_med VARCHAR(100))');
 await c.query('CREATE TABLE users(clinic_id INT,doctor_id INT,account_status VARCHAR(30))');
 await c.query("INSERT INTO specialite VALUES(10,1,'Cardiologie'),(11,1,'Cardiologie'),(20,NULL,'Pédiatrie'),(30,2,'Autre clinique'),(40,1,'Sans médecin')");
 await c.query("INSERT INTO medecin VALUES(1,10,'A'),(2,10,'B'),(3,20,'C'),(4,20,'D'),(5,30,'E'),(6,20,'F'),(8,11,'G')");
 await c.query("INSERT INTO users VALUES(1,3,'active'),(2,4,'active'),(2,5,'active'),(1,6,'suspended')");
 const rows=await appointmentDoctors(c,1);assert.deepEqual(rows.map(r=>r.idmed),[1,2,8,3]);
 const doctors=rows.map(r=>({id:r.idmed,serviceId:r.serviceId,specialty:r.libelle_spec}));
 const choices=appointmentServiceChoices(doctors);assert.equal(choices.length,3);assert.deepEqual(choices[0].doctors.map(d=>d.id),[1,2]);
 assert.notEqual(appointmentServiceKey(doctors[0]),appointmentServiceKey(doctors[2]));
 assert.equal(choices.find(s=>s.key===appointmentServiceKey(doctors[1])).doctors.find(d=>d.id===2).id,2);
 assert.equal(appointmentServiceChoices([{id:1,specialty:'Démo'},{id:2,specialty:'Démo'}]).length,1);
 await c.beginTransaction();
 assert.equal((await appointmentDoctors(c,1,2)).length,1);
 for(const id of [4,5,6])assert.equal((await appointmentDoctors(c,1,id)).length,0);
 await c.rollback();
 console.log('Rendez-vous : services sans doublons, identifiants distincts, conservation du médecin existant et isolation clinique en lecture/écriture vérifiés.');
} finally {await c.query('DROP DATABASE ??',[database]);await c.end();}
