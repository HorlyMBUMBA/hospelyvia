CREATE TABLE IF NOT EXISTS clinic_subscriptions (
  clinic_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
  plan ENUM('trial','standard','professional') NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status ENUM('active','suspended') NOT NULL DEFAULT 'active',
  modules JSON NOT NULL,
  updated_by VARCHAR(254) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT subscription_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS clinic_subscription_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  clinic_id BIGINT UNSIGNED NOT NULL,
  plan ENUM('trial','standard','professional') NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  status ENUM('active','suspended') NOT NULL,
  modules JSON NOT NULL,
  updated_by VARCHAR(254) NULL,
  note VARCHAR(500) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  KEY subscription_events_clinic (clinic_id, id),
  CONSTRAINT subscription_event_clinic_foreign FOREIGN KEY (clinic_id) REFERENCES clinics(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS subscription_plans (
  id ENUM('trial','standard','professional') NOT NULL PRIMARY KEY,
  modules JSON NOT NULL,
  price_usd DECIMAL(8,2) NULL,
  billing_period ENUM('month','year','subscription') NOT NULL DEFAULT 'subscription',
  version INT UNSIGNED NOT NULL DEFAULT 1,
  updated_by VARCHAR(254) NULL,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;
CREATE TABLE IF NOT EXISTS subscription_plan_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  plan ENUM('trial','standard','professional') NOT NULL,
  modules JSON NOT NULL,
  price_usd DECIMAL(8,2) NULL,
  billing_period ENUM('month','year','subscription') NOT NULL,
  version INT UNSIGNED NOT NULL,
  updated_by VARCHAR(254) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;
