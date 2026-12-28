import type { RowDataPacket } from "mysql2";
import pool from "./database.js";
import { initializeMedicineLocations } from "./medicine-locations-schema.js";

export async function initializeMedicineStock(){
  const [columns]=await pool.query<RowDataPacket[]>("SHOW COLUMNS FROM tproduit");
  if(!columns.some(row=>row.Field==='hospelyvia_active'))await pool.query("ALTER TABLE tproduit ADD COLUMN hospelyvia_active TINYINT(1) NOT NULL DEFAULT 1");
  if(!columns.some(row=>row.Field==='hospelyvia_version'))await pool.query("ALTER TABLE tproduit ADD COLUMN hospelyvia_version BIGINT UNSIGNED NOT NULL DEFAULT 1");
  if(!columns.some(row=>row.Field==='hospelyvia_barcode'))await pool.query("ALTER TABLE tproduit ADD COLUMN hospelyvia_barcode VARCHAR(18) NULL");
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_stock_control(id TINYINT NOT NULL PRIMARY KEY) ENGINE=InnoDB`);
  await pool.query("INSERT IGNORE INTO medicine_stock_control(id) VALUES (1)");
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_stock_baselines(product_id BIGINT NOT NULL PRIMARY KEY,pharmacy DECIMAL(24,8) NOT NULL,depot DECIMAL(24,8) NOT NULL,captured_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(product_id) REFERENCES tproduit(code_prod) ON DELETE RESTRICT) ENGINE=InnoDB`);
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_stock_movements(
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,product_id BIGINT NOT NULL,kind VARCHAR(40) NOT NULL,
    pharmacy_delta DECIMAL(24,8) NOT NULL,depot_delta DECIMAL(24,8) NOT NULL,
    pharmacy_before DECIMAL(24,8) NOT NULL,pharmacy_after DECIMAL(24,8) NOT NULL,depot_before DECIMAL(24,8) NOT NULL,depot_after DECIMAL(24,8) NOT NULL,
    occurred_on DATE NOT NULL,reason VARCHAR(255) NOT NULL,reference VARCHAR(120) NOT NULL DEFAULT '',actor_id BIGINT UNSIGNED NOT NULL,clinic_id BIGINT UNSIGNED NULL,
    purchase_id BIGINT NULL,synthesis_id BIGINT NULL,delivery_event_id BIGINT UNSIGNED NULL,reverses_id BIGINT UNSIGNED NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    KEY medicine_movements_product(product_id,id),KEY medicine_movements_date(occurred_on,id),
    UNIQUE KEY medicine_delivery_once(delivery_event_id),UNIQUE KEY medicine_reversal_once(reverses_id),
    FOREIGN KEY(product_id) REFERENCES tproduit(code_prod) ON DELETE RESTRICT,
    FOREIGN KEY(delivery_event_id) REFERENCES pharmacy_delivery_events(id) ON DELETE RESTRICT,
    FOREIGN KEY(reverses_id) REFERENCES medicine_stock_movements(id) ON DELETE RESTRICT
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_product_events(id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,product_id BIGINT NOT NULL,actor_id BIGINT UNSIGNED NOT NULL,previous_json JSON NULL,current_json JSON NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,KEY medicine_changes_product(product_id,id),FOREIGN KEY(product_id) REFERENCES tproduit(code_prod) ON DELETE RESTRICT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_stock_requests(request_key VARCHAR(80) NOT NULL PRIMARY KEY,fingerprint CHAR(64) NOT NULL,result_json JSON NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`);
  await pool.query(`CREATE TABLE IF NOT EXISTS medicine_rate_events(rate_id BIGINT NOT NULL PRIMARY KEY,actor_id BIGINT UNSIGNED NOT NULL,created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,FOREIGN KEY(rate_id) REFERENCES tdevise_taux(num_taux) ON DELETE RESTRICT) ENGINE=InnoDB`);
  await initializeMedicineLocations();
  // Establish an audit starting point without replaying purchases or changing existing quantities.
  await pool.query("INSERT IGNORE INTO medicine_stock_baselines(product_id,pharmacy,depot) SELECT code_prod,COALESCE(qte_prod,0),COALESCE(qtedepot,0) FROM tproduit");
  await pool.query("INSERT IGNORE INTO tfamille(code_four,nom_four,marge_four,marge_fourdet) VALUES ('DIV','Divers',1.25,1.25)");
}
