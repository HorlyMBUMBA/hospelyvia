CREATE DATABASE IF NOT EXISTS eclinic_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE eclinic_db;

CREATE TABLE IF NOT EXISTS clinics (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name VARCHAR(160) NOT NULL,
  national_id VARCHAR(80) NULL,
  rccm VARCHAR(80) NULL,
  tax_number VARCHAR(80) NULL,
  phone VARCHAR(40) NULL,
  address VARCHAR(255) NULL,
  logo_data MEDIUMTEXT NULL,
  status ENUM('pending', 'active', 'suspended') NOT NULL DEFAULT 'pending',
  reviewed_at TIMESTAMP NULL DEFAULT NULL,
  reviewed_by VARCHAR(254) NULL,
  setup_contact_consent BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NULL,
  name VARCHAR(140) NOT NULL,
  email VARCHAR(254) CHARACTER SET ascii COLLATE ascii_general_ci NOT NULL,
  password_hash VARCHAR(255) NULL,
  role ENUM('clinic_admin', 'clinic_user', 'super_admin') NOT NULL DEFAULT 'clinic_admin',
  account_status ENUM('active', 'invited', 'disabled') NOT NULL DEFAULT 'active',
  permissions JSON NULL,
  doctor_id BIGINT NULL,
  session_version INT UNSIGNED NOT NULL DEFAULT 1,
  super_admin_slot TINYINT GENERATED ALWAYS AS (CASE WHEN role = 'super_admin' THEN 1 ELSE NULL END) STORED,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY users_email_unique (email),
  UNIQUE KEY users_super_admin_unique (super_admin_slot),
  UNIQUE KEY users_clinic_doctor_unique (clinic_id, doctor_id),
  KEY users_clinic_id_index (clinic_id),
  CONSTRAINT users_clinic_id_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinic_user_invitations (
  user_id BIGINT UNSIGNED NOT NULL,
  token_hash BINARY(32) NOT NULL,
  expires_at DATETIME NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id),
  UNIQUE KEY clinic_user_invitation_token_unique (token_hash),
  CONSTRAINT clinic_user_invitation_user_foreign
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS entite (
  code_entite BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  nom_entite VARCHAR(160) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (code_entite),
  UNIQUE KEY entite_clinic_code_unique (clinic_id, code_entite),
  UNIQUE KEY entite_clinic_name_unique (clinic_id, nom_entite),
  CONSTRAINT entite_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS patient (
  IdPat BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  NomPat VARCHAR(180) NOT NULL,
  SexePat ENUM('Femme', 'Homme', 'Autre', 'Non renseigné') NOT NULL DEFAULT 'Non renseigné',
  DateNaisPat DATE NULL,
  AdressePat VARCHAR(255) NULL,
  TelephonePat VARCHAR(40) NULL,
  categorie VARCHAR(80) NULL,
  Lieunais VARCHAR(160) NULL,
  code_entite BIGINT UNSIGNED NOT NULL,
  Profession VARCHAR(140) NULL,
  etatCivil VARCHAR(60) NULL,
  antecedent TEXT NULL,
  idParent BIGINT UNSIGNED NULL,
  fingerprint_template MEDIUMBLOB NULL,
  fingerprint_hash BINARY(32) NULL,
  fingerprint_consent BOOLEAN NOT NULL DEFAULT FALSE,
  fingerprint_consent_at TIMESTAMP NULL DEFAULT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (IdPat),
  UNIQUE KEY patient_clinic_id_unique (clinic_id, IdPat),
  UNIQUE KEY patient_fingerprint_unique (clinic_id, fingerprint_hash),
  KEY patient_clinic_name_index (clinic_id, NomPat),
  KEY patient_clinic_phone_index (clinic_id, TelephonePat),
  KEY patient_clinic_entity_index (clinic_id, code_entite),
  KEY patient_clinic_parent_index (clinic_id, idParent),
  CONSTRAINT patient_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE,
  CONSTRAINT patient_entity_foreign
    FOREIGN KEY (clinic_id, code_entite) REFERENCES entite (clinic_id, code_entite),
  CONSTRAINT patient_parent_foreign
    FOREIGN KEY (idParent) REFERENCES patient (IdPat)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS patient_relations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  patient_id BIGINT UNSIGNED NOT NULL,
  related_patient_id BIGINT UNSIGNED NOT NULL,
  relation_type ENUM('parent', 'child', 'spouse') NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY patient_relation_unique (clinic_id, patient_id, related_patient_id),
  KEY patient_relation_type_index (clinic_id, relation_type, patient_id),
  KEY patient_relation_related_index (clinic_id, related_patient_id),
  CONSTRAINT patient_relation_patient_foreign
    FOREIGN KEY (clinic_id, patient_id) REFERENCES patient (clinic_id, IdPat)
    ON DELETE CASCADE,
  CONSTRAINT patient_relation_related_foreign
    FOREIGN KEY (clinic_id, related_patient_id) REFERENCES patient (clinic_id, IdPat)
    ON DELETE CASCADE,
  CONSTRAINT patient_relation_not_self CHECK (patient_id <> related_patient_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS specialite (
  idSpec BIGINT NOT NULL AUTO_INCREMENT,
  libelle_spec VARCHAR(50) NOT NULL,
  PRIMARY KEY (idSpec)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS medecin (
  idmed BIGINT NOT NULL AUTO_INCREMENT,
  idspec BIGINT NOT NULL,
  noms_med VARCHAR(140) NOT NULL,
  PRIMARY KEY (idmed),
  KEY medecin_specialite_index (idspec),
  CONSTRAINT medecin_specialite_foreign
    FOREIGN KEY (idspec) REFERENCES specialite (idSpec)
    ON UPDATE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS chambre (
  IdCh BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  NomCh VARCHAR(100) NOT NULL,
  CapaciteCh INT UNSIGNED NOT NULL DEFAULT 1,
  EtatCh INT UNSIGNED NOT NULL DEFAULT 0,
  PRIMARY KEY (IdCh),
  UNIQUE KEY chambre_clinic_id_unique (clinic_id, IdCh),
  UNIQUE KEY chambre_clinic_name_unique (clinic_id, NomCh),
  CONSTRAINT chambre_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE,
  CONSTRAINT chambre_capacity_positive CHECK (CapaciteCh > 0)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS hospitalisation (
  IdAdm BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdPat BIGINT UNSIGNED NOT NULL,
  IDCons BIGINT NULL,
  idmed BIGINT NOT NULL,
  IdCh BIGINT UNSIGNED NOT NULL,
  DateAdm DATE NOT NULL,
  HeureAdm TIME NOT NULL,
  TypeAdm VARCHAR(30) NOT NULL,
  MotifAdm VARCHAR(255) NOT NULL,
  NomAccompagnant VARCHAR(100) NULL,
  LienParental VARCHAR(50) NULL,
  DateSortie DATE NULL,
  HeureSortie TIME NULL,
  MotifSortie VARCHAR(50) NULL,
  Observation TEXT NULL,
  TypeSortie ENUM('standard','transfert_externe') NULL,
  EtablissementDestination VARCHAR(180) NULL,
  ServiceDestination VARCHAR(120) NULL,
  MotifMedicalTransfert TEXT NULL,
  DocumentsTransmis TEXT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (IdAdm),
  UNIQUE KEY hospitalisation_clinic_id_unique (clinic_id, IdAdm),
  KEY hospitalisation_clinic_open_index (clinic_id, DateSortie, DateAdm),
  KEY hospitalisation_patient_index (clinic_id, IdPat, DateAdm),
  KEY hospitalisation_consultation_index (clinic_id, IDCons, IdPat),
  KEY hospitalisation_room_open_index (clinic_id, IdCh, DateSortie),
  CONSTRAINT hospitalisation_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE,
  CONSTRAINT hospitalisation_patient_foreign
    FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat)
    ON DELETE RESTRICT,
  CONSTRAINT hospitalisation_doctor_foreign
    FOREIGN KEY (idmed) REFERENCES medecin (idmed)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  CONSTRAINT hospitalisation_room_foreign
    FOREIGN KEY (clinic_id, IdCh) REFERENCES chambre (clinic_id, IdCh)
    ON DELETE RESTRICT
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS hospitalisation_transferts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdAdm BIGINT UNSIGNED NOT NULL,
  from_room_id BIGINT UNSIGNED NOT NULL,
  to_room_id BIGINT UNSIGNED NOT NULL,
  from_doctor_id BIGINT NULL,
  to_doctor_id BIGINT NULL,
  transfer_date DATE NOT NULL,
  transfer_time TIME NOT NULL,
  reason VARCHAR(255) NOT NULL,
  observation TEXT NULL,
  transferred_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY hospitalization_transfer_history (clinic_id, IdAdm, transfer_date, transfer_time),
  CONSTRAINT hospitalization_transfer_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT hospitalization_transfer_stay_foreign FOREIGN KEY (clinic_id, IdAdm) REFERENCES hospitalisation (clinic_id, IdAdm) ON DELETE CASCADE,
  CONSTRAINT hospitalization_transfer_from_room_foreign FOREIGN KEY (clinic_id, from_room_id) REFERENCES chambre (clinic_id, IdCh) ON DELETE RESTRICT,
  CONSTRAINT hospitalization_transfer_to_room_foreign FOREIGN KEY (clinic_id, to_room_id) REFERENCES chambre (clinic_id, IdCh) ON DELETE RESTRICT,
  CONSTRAINT hospitalization_transfer_from_doctor_foreign FOREIGN KEY (from_doctor_id) REFERENCES medecin (idmed) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT hospitalization_transfer_to_doctor_foreign FOREIGN KEY (to_doctor_id) REFERENCES medecin (idmed) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT hospitalization_transfer_user_foreign FOREIGN KEY (transferred_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pelevement (
  IdPrel BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdAdm BIGINT UNSIGNED NOT NULL,
  DatePrel DATE NOT NULL,
  HeurePrel TIME NOT NULL,
  Temperature DECIMAL(5,2) NULL,
  Pouls SMALLINT UNSIGNED NULL,
  Respiration SMALLINT UNSIGNED NULL,
  TA_Systolique SMALLINT UNSIGNED NULL,
  TA_Diastolique SMALLINT UNSIGNED NULL,
  Sa02 DECIMAL(5,2) NULL,
  Intervention VARCHAR(255) NULL,
  Observation MEDIUMTEXT NULL,
  poid DECIMAL(7,2) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (IdPrel),
  KEY pelevement_stay_date_index (clinic_id, IdAdm, DatePrel, HeurePrel),
  CONSTRAINT pelevement_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT pelevement_stay_foreign FOREIGN KEY (clinic_id, IdAdm) REFERENCES hospitalisation (clinic_id, IdAdm) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS traitement (
  IdTraite BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdAdm BIGINT UNSIGNED NOT NULL,
  DateTraite DATE NOT NULL,
  JourTraite VARCHAR(30) NOT NULL,
  HeureTraite TIME NOT NULL,
  Traitement_Pat MEDIUMTEXT NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (IdTraite),
  KEY traitement_stay_date_index (clinic_id, IdAdm, DateTraite, HeureTraite),
  CONSTRAINT traitement_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT traitement_stay_foreign FOREIGN KEY (clinic_id, IdAdm) REFERENCES hospitalisation (clinic_id, IdAdm) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS rendezvous (
  IDRDV BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  DateRDV DATE NOT NULL,
  HeureRDV TIME NOT NULL,
  IdPat BIGINT UNSIGNED NOT NULL,
  idmed BIGINT NOT NULL,
  motifRDV VARCHAR(500) NOT NULL,
  StatutRDV ENUM('scheduled', 'confirmed', 'completed', 'cancelled', 'no_show') NOT NULL DEFAULT 'scheduled',
  RescheduledFromID BIGINT UNSIGNED NULL,
  DateRealisee DATETIME NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (IDRDV),
  UNIQUE KEY rendezvous_clinic_id_unique (clinic_id, IDRDV),
  UNIQUE KEY rendezvous_clinic_appointment_patient_unique (clinic_id, IDRDV, IdPat),
  KEY rendezvous_schedule_lock_index (clinic_id, DateRDV, HeureRDV, idmed, StatutRDV),
  KEY rendezvous_patient_date_index (clinic_id, IdPat, DateRDV),
  KEY rendezvous_rescheduled_from_index (clinic_id, RescheduledFromID),
  CONSTRAINT rendezvous_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE,
  CONSTRAINT rendezvous_patient_foreign
    FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat)
    ON DELETE RESTRICT,
  CONSTRAINT rendezvous_doctor_foreign
    FOREIGN KEY (idmed) REFERENCES medecin (idmed)
    ON DELETE RESTRICT
    ON UPDATE CASCADE,
  CONSTRAINT rendezvous_rescheduled_from_foreign
    FOREIGN KEY (clinic_id, RescheduledFromID) REFERENCES rendezvous (clinic_id, IDRDV)
    ON DELETE RESTRICT,
  CONSTRAINT rendezvous_realization_status_check
    CHECK (
      (StatutRDV = 'completed' AND DateRealisee IS NOT NULL)
      OR (StatutRDV <> 'completed' AND DateRealisee IS NULL)
    )
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS consultation (
  IDCons BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IDRDV BIGINT UNSIGNED NULL,
  idmed BIGINT NOT NULL,
  IdPat BIGINT UNSIGNED NOT NULL,
  dateCons DATE NOT NULL,
  HeureCons TIME NOT NULL,
  plainte MEDIUMTEXT NOT NULL,
  examenClinique MEDIUMTEXT NOT NULL,
  Diagnostic MEDIUMTEXT NOT NULL,
  trait_soins MEDIUMTEXT NOT NULL,
  hma MEDIUMTEXT NOT NULL,
  CA MEDIUMTEXT NOT NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  author_name VARCHAR(140) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (IDCons),
  UNIQUE KEY consultation_appointment_unique (clinic_id, IDRDV),
  UNIQUE KEY consultation_clinic_id_unique (clinic_id, IDCons),
  UNIQUE KEY consultation_clinic_consultation_patient_unique (clinic_id, IDCons, IdPat),
  KEY consultation_patient_date_index (clinic_id, IdPat, dateCons, HeureCons),
  CONSTRAINT consultation_clinic_foreign
    FOREIGN KEY (clinic_id) REFERENCES clinics (id)
    ON DELETE CASCADE,
  CONSTRAINT consultation_appointment_foreign
    FOREIGN KEY (clinic_id, IDRDV) REFERENCES rendezvous (clinic_id, IDRDV)
    ON DELETE RESTRICT,
  CONSTRAINT consultation_appointment_patient_foreign
    FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat)
    ON DELETE RESTRICT,
  CONSTRAINT consultation_patient_foreign
    FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat)
    ON DELETE RESTRICT,
  CONSTRAINT consultation_doctor_foreign
    FOREIGN KEY (idmed) REFERENCES medecin (idmed)
    ON UPDATE CASCADE,
  CONSTRAINT consultation_author_foreign
    FOREIGN KEY (created_by_user_id) REFERENCES users (id)
    ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS preleverecept (
  IdPrel BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdPat BIGINT UNSIGNED NOT NULL,
  IDRDV BIGINT UNSIGNED NULL,
  IDCons BIGINT NULL,
  DatePrel DATE NOT NULL,
  HeurePrel TIME NOT NULL,
  Temperature DECIMAL(5,2) NULL,
  poids DECIMAL(6,2) NULL,
  taille DECIMAL(6,2) NULL,
  pt DECIMAL(6,2) NULL,
  ta_systolique SMALLINT UNSIGNED NULL,
  ta_diastolique SMALLINT UNSIGNED NULL,
  pouls SMALLINT UNSIGNED NULL,
  recorded_by_user_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (IdPrel),
  UNIQUE KEY preleverecept_clinic_id_unique (clinic_id, IdPrel),
  KEY preleverecept_patient_date_index (clinic_id, IdPat, DatePrel, HeurePrel),
  KEY preleverecept_appointment_index (clinic_id, IDRDV, IdPat),
  KEY preleverecept_consultation_index (clinic_id, IDCons, IdPat),
  CONSTRAINT preleverecept_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT preleverecept_patient_foreign FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat) ON DELETE CASCADE,
  CONSTRAINT preleverecept_appointment_foreign FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat) ON DELETE RESTRICT,
  CONSTRAINT preleverecept_consultation_foreign FOREIGN KEY (clinic_id, IDCons, IdPat) REFERENCES consultation (clinic_id, IDCons, IdPat) ON DELETE RESTRICT,
  CONSTRAINT preleverecept_user_foreign FOREIGN KEY (recorded_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS vitals_intake_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  IdPat BIGINT UNSIGNED NOT NULL,
  IDRDV BIGINT UNSIGNED NULL,
  requested_by_user_id BIGINT UNSIGNED NOT NULL,
  completed_by_user_id BIGINT UNSIGNED NULL,
  completed_prelevement_id BIGINT UNSIGNED NULL,
  status ENUM('pending', 'completed', 'cancelled') NOT NULL DEFAULT 'pending',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY vitals_intake_queue_index (clinic_id, status, created_at),
  KEY vitals_intake_appointment_index (clinic_id, IDRDV, IdPat),
  CONSTRAINT vitals_intake_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT vitals_intake_patient_foreign FOREIGN KEY (clinic_id, IdPat) REFERENCES patient (clinic_id, IdPat) ON DELETE CASCADE,
  CONSTRAINT vitals_intake_appointment_foreign FOREIGN KEY (clinic_id, IDRDV, IdPat) REFERENCES rendezvous (clinic_id, IDRDV, IdPat) ON DELETE RESTRICT,
  CONSTRAINT vitals_intake_requested_by_foreign FOREIGN KEY (requested_by_user_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT vitals_intake_completed_by_foreign FOREIGN KEY (completed_by_user_id) REFERENCES users (id) ON DELETE SET NULL,
  CONSTRAINT vitals_intake_prelevement_foreign FOREIGN KEY (completed_prelevement_id) REFERENCES preleverecept (IdPrel) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pharmacy_delivery_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  line_item BIGINT UNSIGNED NOT NULL,
  order_number VARCHAR(80) NOT NULL,
  event_type ENUM('delivered', 'substituted', 'not_delivered') NOT NULL,
  prescribed_product_id BIGINT NOT NULL,
  prescribed_product_name VARCHAR(255) NOT NULL,
  delivered_product_id BIGINT NULL,
  delivered_product_name VARCHAR(255) NULL,
  quantity DECIMAL(12,3) NOT NULL,
  reason VARCHAR(255) NULL,
  stock_before DECIMAL(12,3) NULL,
  stock_after DECIMAL(12,3) NULL,
  performed_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY pharmacy_delivery_line_history_index (clinic_id, line_item, id),
  KEY pharmacy_delivery_queue_index (clinic_id, event_type, created_at),
  CONSTRAINT pharmacy_delivery_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT pharmacy_delivery_user_foreign FOREIGN KEY (performed_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS maternity_episodes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  patient_id BIGINT UNSIGNED NOT NULL,
  doctor_id BIGINT NULL,
  last_menstrual_date DATE NULL,
  estimated_delivery_date DATE NULL,
  gravida SMALLINT UNSIGNED NULL,
  parity SMALLINT UNSIGNED NULL,
  status ENUM('ongoing', 'delivered', 'closed') NOT NULL DEFAULT 'ongoing',
  delivery_date DATE NULL,
  delivery_outcome VARCHAR(255) NULL,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY maternity_episode_clinic_id_unique (clinic_id, id),
  KEY maternity_patient_status_index (clinic_id, patient_id, status, estimated_delivery_date),
  CONSTRAINT maternity_episode_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT maternity_episode_patient_foreign FOREIGN KEY (clinic_id, patient_id) REFERENCES patient (clinic_id, IdPat) ON DELETE RESTRICT,
  CONSTRAINT maternity_episode_doctor_foreign FOREIGN KEY (doctor_id) REFERENCES medecin (idmed) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT maternity_episode_user_foreign FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS maternity_visits (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  episode_id BIGINT UNSIGNED NOT NULL,
  visit_date DATE NOT NULL,
  gestational_weeks TINYINT UNSIGNED NULL,
  weight DECIMAL(6,2) NULL,
  systolic SMALLINT UNSIGNED NULL,
  diastolic SMALLINT UNSIGNED NULL,
  fetal_heart_rate SMALLINT UNSIGNED NULL,
  fundal_height DECIMAL(5,2) NULL,
  complaint TEXT NULL,
  assessment TEXT NULL,
  plan TEXT NULL,
  recorded_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY maternity_visit_clinic_id_unique (clinic_id, id),
  KEY maternity_visit_episode_date_index (clinic_id, episode_id, visit_date),
  CONSTRAINT maternity_visit_episode_foreign FOREIGN KEY (clinic_id, episode_id) REFERENCES maternity_episodes (clinic_id, id) ON DELETE CASCADE,
  CONSTRAINT maternity_visit_user_foreign FOREIGN KEY (recorded_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinic_invoices (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  patient_id BIGINT UNSIGNED NOT NULL,
  invoice_number VARCHAR(40) NOT NULL,
  invoice_date DATE NOT NULL,
  status ENUM('unpaid', 'partial', 'paid', 'cancelled') NOT NULL DEFAULT 'unpaid',
  total_amount DECIMAL(12,2) NOT NULL DEFAULT 0,
  created_by_user_id BIGINT UNSIGNED NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY clinic_invoice_number_unique (clinic_id, invoice_number),
  UNIQUE KEY clinic_invoice_id_unique (clinic_id, id),
  KEY clinic_invoice_patient_date_index (clinic_id, patient_id, invoice_date),
  CONSTRAINT clinic_invoice_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE,
  CONSTRAINT clinic_invoice_patient_foreign FOREIGN KEY (clinic_id, patient_id) REFERENCES patient (clinic_id, IdPat) ON DELETE RESTRICT,
  CONSTRAINT clinic_invoice_user_foreign FOREIGN KEY (created_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinic_fee_catalog (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  fee_code VARCHAR(60) NOT NULL,
  label VARCHAR(180) NOT NULL,
  category ENUM('consultation','vitals','exam','hospital_day','other') NOT NULL,
  unit_price DECIMAL(12,2) NOT NULL DEFAULT 0,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY clinic_fee_code_unique (clinic_id, fee_code),
  KEY clinic_fee_active_category (clinic_id, active, category),
  CONSTRAINT clinic_fee_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics (id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinic_invoice_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  invoice_id BIGINT UNSIGNED NOT NULL,
  description VARCHAR(255) NOT NULL,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  unit_price DECIMAL(12,2) NOT NULL,
  line_total DECIMAL(12,2) NOT NULL,
  fee_id BIGINT UNSIGNED NULL,
  source_type ENUM('manual','consultation','vitals','exam','hospital_day') NOT NULL DEFAULT 'manual',
  source_id BIGINT UNSIGNED NULL,
  source_date DATE NULL,
  UNIQUE KEY clinic_invoice_item_source_unique (clinic_id, source_type, source_id, source_date),
  KEY clinic_invoice_item_source_index (clinic_id, source_type, source_id),
  PRIMARY KEY (id),
  KEY clinic_invoice_item_parent_index (clinic_id, invoice_id),
  CONSTRAINT clinic_invoice_item_parent_foreign FOREIGN KEY (clinic_id, invoice_id) REFERENCES clinic_invoices (clinic_id, id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clinic_invoice_payments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  clinic_id BIGINT UNSIGNED NOT NULL,
  invoice_id BIGINT UNSIGNED NOT NULL,
  amount DECIMAL(12,2) NOT NULL,
  payment_method ENUM('cash', 'mobile_money', 'bank', 'insurance', 'other') NOT NULL DEFAULT 'cash',
  reference VARCHAR(120) NULL,
  paid_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  received_by_user_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  KEY clinic_invoice_payment_parent_index (clinic_id, invoice_id, paid_at),
  CONSTRAINT clinic_invoice_payment_parent_foreign FOREIGN KEY (clinic_id, invoice_id) REFERENCES clinic_invoices (clinic_id, id) ON DELETE CASCADE,
  CONSTRAINT clinic_invoice_payment_user_foreign FOREIGN KEY (received_by_user_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB;

