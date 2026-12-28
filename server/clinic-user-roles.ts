import type { RowDataPacket } from "mysql2";
import type { PoolConnection } from "mysql2/promise";
import pool from "./database.js";
import { parseClinicTeamRoleIds, type ClinicTeamRoleId } from "../shared/clinic-team-roles.js";

export async function initializeClinicUserRoles(){
  const [indexes]=await pool.query<RowDataPacket[]>("SHOW INDEX FROM users WHERE Key_name='users_clinic_user_unique'");
  if(!indexes.length)await pool.query("ALTER TABLE users ADD UNIQUE KEY users_clinic_user_unique(clinic_id,id)");
  await pool.query(`CREATE TABLE IF NOT EXISTS clinic_user_roles (
    clinic_id BIGINT UNSIGNED NOT NULL,user_id BIGINT UNSIGNED NOT NULL,role_code VARCHAR(40) NOT NULL,
    assigned_by_user_id BIGINT UNSIGNED NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY(user_id,role_code),KEY user_roles_clinic_user(clinic_id,user_id),
    CONSTRAINT user_roles_user_fk FOREIGN KEY(clinic_id,user_id) REFERENCES users(clinic_id,id) ON DELETE CASCADE,
    CONSTRAINT user_roles_actor_fk FOREIGN KEY(assigned_by_user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS clinic_user_role_events (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,clinic_id BIGINT UNSIGNED NOT NULL,
    user_id BIGINT UNSIGNED NOT NULL,actor_user_id BIGINT UNSIGNED NULL,
    previous_roles JSON NOT NULL,assigned_roles JSON NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY role_events_clinic_user(clinic_id,user_id),
    CONSTRAINT role_events_clinic_fk FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE CASCADE,
    CONSTRAINT role_events_actor_fk FOREIGN KEY(actor_user_id) REFERENCES users(id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
}
export async function assignedClinicRoles(clinicId:number,userId:number,connection:Pick<PoolConnection,"execute">=pool):Promise<ClinicTeamRoleId[]>{
  const [rows]=await connection.execute<RowDataPacket[]>("SELECT role_code FROM clinic_user_roles WHERE clinic_id=? AND user_id=? ORDER BY role_code",[clinicId,userId]);
  return rows.flatMap(row=>parseClinicTeamRoleIds([row.role_code])??[]);
}
// Call only after locking and validating the target clinic_user row in the same transaction.
export async function writeClinicRoles(connection:PoolConnection,clinicId:number,userId:number,ids:ClinicTeamRoleId[],actorId:number){
  const previous=await assignedClinicRoles(clinicId,userId,connection);const sorted=[...ids].sort();
  if(JSON.stringify(previous)===JSON.stringify(sorted))return;
  await connection.execute("DELETE FROM clinic_user_roles WHERE clinic_id=? AND user_id=?",[clinicId,userId]);
  for(const id of sorted)await connection.execute("INSERT INTO clinic_user_roles(clinic_id,user_id,role_code,assigned_by_user_id) VALUES (?,?,?,?)",[clinicId,userId,id,actorId]);
  await connection.execute("INSERT INTO clinic_user_role_events(clinic_id,user_id,actor_user_id,previous_roles,assigned_roles) VALUES (?,?,?,?,?)",[clinicId,userId,actorId,JSON.stringify(previous),JSON.stringify(sorted)]);
}
