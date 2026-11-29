import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import {
  computeChainHash,
  encryptLogPayload,
  generateSignedQrToken,
  hashSecret,
} from './crypto.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'authshield.db');

function openResilientDatabase(dbPath: string): Database.Database {
  const configure = (instance: Database.Database) => {
    instance.pragma('journal_mode = WAL');
    instance.pragma('synchronous = NORMAL');
    instance.pragma('foreign_keys = ON');
    instance.pragma('cache_size = -16000');
    const check = instance.pragma('quick_check', { simple: true });
    if (check !== 'ok') {
      throw new Error(`SQLite quick_check failed: ${String(check)}`);
    }
    return instance;
  };

  try {
    return configure(new Database(dbPath));
  } catch {
    for (const suffix of ['', '-wal', '-shm']) {
      try {
        if (fs.existsSync(dbPath + suffix)) {
          fs.unlinkSync(dbPath + suffix);
        }
      } catch {
        // ignore cleanup error
      }
    }
    return configure(new Database(dbPath));
  }
}

export const db = openResilientDatabase(DB_PATH);

export interface DefaultWidgetConfig {
  id: string;
  title: string;
  visible: boolean;
  span: 1 | 2;
}

export const DEFAULT_DASHBOARD_LAYOUT: DefaultWidgetConfig[] = [
  { id: 'attendance_chart', title: 'Live Attendance & Access Volume', visible: true, span: 2 },
  { id: 'threat_alerts', title: 'Real-Time Threat Detection', visible: true, span: 1 },
  { id: 'expiring_emails', title: '3-Day Expiration Email Queue', visible: true, span: 1 },
  { id: 'multi_site_ngrok', title: 'Multi-Location ngrok Tunnels', visible: true, span: 1 },
  { id: 'equipment_status', title: 'Daily Equipment Maintenance', visible: true, span: 1 },
  { id: 'encrypted_logs', title: 'Recent Encrypted Entry Logs', visible: true, span: 2 },
];

export function initDatabase(): void {
  db.exec(`
    -- =========================================================================
    -- 1. RBAC CORE TABLES (Roles, Permissions, Role-Permissions, Scopes, Users)
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS roles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      hierarchy_level INTEGER NOT NULL,
      is_system INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS permissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      resource TEXT NOT NULL,
      action TEXT NOT NULL,
      scope_tier TEXT NOT NULL,
      description TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role_id INTEGER NOT NULL,
      permission_id INTEGER NOT NULL,
      PRIMARY KEY (role_id, permission_id),
      FOREIGN KEY (role_id) REFERENCES roles(id) ON DELETE CASCADE,
      FOREIGN KEY (permission_id) REFERENCES permissions(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      ngrok_url TEXT NOT NULL,
      tunnel_status TEXT NOT NULL DEFAULT 'online',
      active_gates INTEGER NOT NULL DEFAULT 4,
      latency_ms INTEGER NOT NULL DEFAULT 18,
      last_heartbeat TEXT NOT NULL DEFAULT (datetime('now')),
      sync_version TEXT NOT NULL DEFAULT 'v2026.11.27-enc'
    );

    CREATE TABLE IF NOT EXISTS subscription_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      monthly_price_ngn INTEGER NOT NULL DEFAULT 45000,
      monthly_price_cents INTEGER NOT NULL,
      duration_days INTEGER NOT NULL,
      access_zones TEXT NOT NULL,
      guest_passes INTEGER NOT NULL DEFAULT 0,
      biometric_enabled INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_code TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      country TEXT NOT NULL DEFAULT 'Nigeria',
      state_region TEXT NOT NULL DEFAULT 'Lagos',
      local_province TEXT NOT NULL DEFAULT 'Ikeja',
      location_id INTEGER NOT NULL,
      plan_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      subscription_start TEXT NOT NULL,
      subscription_end TEXT NOT NULL,
      serial_code TEXT NOT NULL UNIQUE,
      pin_hash TEXT NOT NULL,
      pin_hint TEXT NOT NULL,
      pin_customized INTEGER NOT NULL DEFAULT 0,
      fingerprint_template_id TEXT NOT NULL UNIQUE,
      face_vector_id TEXT NOT NULL UNIQUE,
      qr_secret_token TEXT NOT NULL UNIQUE,
      reminder_3day_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (location_id) REFERENCES locations(id),
      FOREIGN KEY (plan_id) REFERENCES subscription_plans(id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role_id INTEGER NOT NULL,
      member_id INTEGER,
      password_hash TEXT NOT NULL,
      pin_hash TEXT NOT NULL,
      biometric_token TEXT NOT NULL UNIQUE,
      serial_key TEXT NOT NULL UNIQUE,
      qr_login_token TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'active',
      dashboard_layout_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (role_id) REFERENCES roles(id),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS user_location_scopes (
      user_id INTEGER NOT NULL,
      location_id INTEGER NOT NULL,
      PRIMARY KEY (user_id, location_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS rbac_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id INTEGER,
      actor_email TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      required_permission TEXT NOT NULL,
      decision TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    -- =========================================================================
    -- 2. HIGH-SPEED ACCESS & ENCRYPTED AUDIT TABLES
    -- =========================================================================
    CREATE TABLE IF NOT EXISTS access_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER,
      member_name_masked TEXT NOT NULL,
      location_id INTEGER NOT NULL,
      gate_label TEXT NOT NULL,
      auth_method TEXT NOT NULL,
      decision TEXT NOT NULL,
      deny_reason TEXT,
      latency_ms REAL NOT NULL,
      ciphertext TEXT NOT NULL,
      iv TEXT NOT NULL,
      auth_tag TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL,
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS equipment_maintenance (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_code TEXT NOT NULL UNIQUE,
      equipment_name TEXT NOT NULL,
      category TEXT NOT NULL,
      location_id INTEGER NOT NULL,
      condition_status TEXT NOT NULL DEFAULT 'operational',
      last_inspected_at TEXT NOT NULL,
      next_due_at TEXT NOT NULL,
      inspector_name TEXT NOT NULL,
      notes TEXT NOT NULL,
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS security_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      severity TEXT NOT NULL,
      alert_type TEXT NOT NULL,
      location_id INTEGER NOT NULL,
      member_id INTEGER,
      title TEXT NOT NULL,
      details TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT,
      FOREIGN KEY (location_id) REFERENCES locations(id),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS notification_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      recipient_email TEXT NOT NULL,
      notification_type TEXT NOT NULL,
      days_remaining INTEGER NOT NULL,
      subject TEXT NOT NULL,
      body_preview TEXT NOT NULL,
      dispatch_status TEXT NOT NULL DEFAULT 'sent',
      scheduled_for TEXT NOT NULL,
      sent_at TEXT,
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sync_devices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      device_name TEXT NOT NULL,
      platform TEXT NOT NULL,
      location_id INTEGER NOT NULL,
      app_version TEXT NOT NULL,
      encryption_cipher TEXT NOT NULL DEFAULT 'AES-256-GCM + TLS 1.3',
      sync_status TEXT NOT NULL DEFAULT 'synced',
      last_synced_at TEXT NOT NULL DEFAULT (datetime('now')),
      device_fingerprint TEXT NOT NULL UNIQUE,
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS app_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS biometric_sensors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sensor_code TEXT NOT NULL UNIQUE,
      location_id INTEGER NOT NULL,
      gate_label TEXT NOT NULL,
      sensor_type TEXT NOT NULL CHECK(sensor_type IN ('fingerprint', 'facial')),
      hardware_model TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'online' CHECK(status IN ('online', 'needs_calibration', 'offline')),
      sensitivity_threshold INTEGER NOT NULL DEFAULT 88,
      liveness_strictness TEXT NOT NULL DEFAULT 'high' CHECK(liveness_strictness IN ('standard', 'high', 'maximum')),
      anti_spoof_enabled INTEGER NOT NULL DEFAULT 1,
      false_accept_rate TEXT NOT NULL DEFAULT '0.001%',
      avg_match_ms INTEGER NOT NULL DEFAULT 140,
      last_calibrated_at TEXT NOT NULL DEFAULT (datetime('now')),
      calibrated_by TEXT NOT NULL DEFAULT 'system@kaylixsoft.com',
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS card_readers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reader_code TEXT NOT NULL UNIQUE,
      location_id INTEGER NOT NULL,
      gate_label TEXT NOT NULL,
      hardware_model TEXT NOT NULL,
      card_technology TEXT NOT NULL DEFAULT 'MIFARE_13_56MHZ'
        CHECK(card_technology IN ('RFID_125KHZ', 'MIFARE_13_56MHZ', 'NFC_ISO14443A', 'MAGSTRIPE_ISO7811', 'DUAL_FREQ_RFID_NFC')),
      connection_interface TEXT NOT NULL DEFAULT 'WIEGAND_26'
        CHECK(connection_interface IN ('USB_HID', 'WIEGAND_26', 'WIEGAND_34', 'RS485_OSDP', 'TCP_IP_ETHERNET', 'SERIAL_COM')),
      port_or_address TEXT NOT NULL DEFAULT '192.168.10.41:4370',
      uid_format TEXT NOT NULL DEFAULT 'HEX_MSB'
        CHECK(uid_format IN ('HEX_MSB', 'HEX_LSB', 'DECIMAL_10', 'WIEGAND_FC_CN')),
      read_range_cm INTEGER NOT NULL DEFAULT 6,
      encryption_mode TEXT NOT NULL DEFAULT 'AES_128_DESFIRE'
        CHECK(encryption_mode IN ('AES_128_DESFIRE', 'MIFARE_CRYPTO1', 'PLAIN_UID_ONLY')),
      buzzer_enabled INTEGER NOT NULL DEFAULT 1,
      led_feedback_enabled INTEGER NOT NULL DEFAULT 1,
      auto_unlock_relay_ms INTEGER NOT NULL DEFAULT 3000,
      fallback_pin_allowed INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'online' CHECK(status IN ('online', 'needs_calibration', 'offline')),
      avg_read_ms INTEGER NOT NULL DEFAULT 42,
      last_configured_at TEXT NOT NULL DEFAULT (datetime('now')),
      configured_by TEXT NOT NULL DEFAULT 'system@kaylixsoft.com',
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS facility_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      location_id INTEGER NOT NULL,
      event_type TEXT NOT NULL CHECK(event_type IN ('class', 'shift', 'peak_hour')),
      title TEXT NOT NULL,
      event_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      assigned_person TEXT NOT NULL DEFAULT '',
      zone_label TEXT NOT NULL DEFAULT 'Main Floor',
      capacity INTEGER NOT NULL DEFAULT 0,
      booked_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
      notes TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT 'system@kaylixsoft.com',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS inventory_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      item_name TEXT NOT NULL,
      category TEXT NOT NULL,
      facility_type TEXT NOT NULL DEFAULT 'Gym',
      location_id INTEGER NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      reorder_level INTEGER NOT NULL DEFAULT 10,
      unit TEXT NOT NULL DEFAULT 'units',
      unit_price_ngn INTEGER NOT NULL DEFAULT 0,
      unit_price_cents INTEGER NOT NULL DEFAULT 0,
      supplier TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      last_restocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_by TEXT NOT NULL DEFAULT 'system@kaylixsoft.com',
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE TABLE IF NOT EXISTS inventory_stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      item_name TEXT NOT NULL,
      location_id INTEGER NOT NULL,
      movement_type TEXT NOT NULL CHECK(movement_type IN ('registration', 'restock', 'deduction', 'threshold_update')),
      quantity_delta INTEGER NOT NULL DEFAULT 0,
      resulting_quantity INTEGER NOT NULL DEFAULT 0,
      notes TEXT NOT NULL DEFAULT '',
      recorded_at TEXT NOT NULL DEFAULT (datetime('now')),
      performed_by TEXT NOT NULL DEFAULT 'system@kaylixsoft.com',
      FOREIGN KEY (item_id) REFERENCES inventory_items(id) ON DELETE CASCADE,
      FOREIGN KEY (location_id) REFERENCES locations(id)
    );

    CREATE INDEX IF NOT EXISTS idx_inv_movements_loc_time
      ON inventory_stock_movements(location_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS software_licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hardware_id TEXT NOT NULL,
      license_mode TEXT NOT NULL CHECK(license_mode IN ('existing', 'new_key', 'trial')),
      plan_code TEXT NOT NULL CHECK(plan_code IN ('TRAL', 'BASC', 'STND', 'PROF', 'ENTR')),
      plan_name TEXT NOT NULL,
      license_key TEXT NOT NULL,
      business_name TEXT NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      branch_city TEXT NOT NULL DEFAULT '',
      hq_network_id TEXT NOT NULL DEFAULT '',
      install_dir TEXT NOT NULL DEFAULT 'C:\\Program Files\\KaylixSoft\\AuthShield',
      service_port INTEGER NOT NULL DEFAULT 3000,
      eula_accepted_at TEXT NOT NULL DEFAULT (datetime('now')),
      activated_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'reset', 'expired'))
    );

    CREATE TABLE IF NOT EXISTS issued_licenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      license_key TEXT NOT NULL UNIQUE,
      hq_network_id TEXT NOT NULL DEFAULT '',
      plan_code TEXT NOT NULL CHECK(plan_code IN ('TRAL', 'BASC', 'STND', 'PROF', 'ENTR')),
      plan_name TEXT NOT NULL,
      duration_days INTEGER NOT NULL DEFAULT 365,
      is_perpetual INTEGER NOT NULL DEFAULT 0,
      hardware_id TEXT NOT NULL DEFAULT '',
      business_name TEXT NOT NULL,
      contact_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      branch_city TEXT NOT NULL DEFAULT '',
      max_branches INTEGER NOT NULL DEFAULT 1,
      max_gates INTEGER NOT NULL DEFAULT 2,
      max_members INTEGER NOT NULL DEFAULT 300,
      notes TEXT NOT NULL DEFAULT '',
      signature_hash TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'issued' CHECK(status IN ('issued', 'activated', 'revoked', 'expired')),
      issued_by TEXT NOT NULL,
      issued_at TEXT NOT NULL DEFAULT (datetime('now')),
      expires_at TEXT,
      activated_at TEXT,
      activated_hardware_id TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_issued_licenses_key ON issued_licenses(license_key);
    CREATE INDEX IF NOT EXISTS idx_issued_licenses_status ON issued_licenses(status, issued_at DESC);

    CREATE TABLE IF NOT EXISTS license_fraud_blocks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      incident_code TEXT NOT NULL UNIQUE,
      blocked_hardware_id TEXT NOT NULL,
      blocked_motherboard_serial TEXT NOT NULL DEFAULT '',
      blocked_system_uuid TEXT NOT NULL DEFAULT '',
      blocked_hostname TEXT NOT NULL DEFAULT '',
      blocked_ip TEXT NOT NULL DEFAULT '',
      attempted_license_key TEXT NOT NULL,
      registered_hardware_id TEXT NOT NULL,
      registered_business_name TEXT NOT NULL DEFAULT '',
      fraud_reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'blocked' CHECK(status IN ('blocked', 'lifted')),
      detected_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_by TEXT,
      resolved_at TEXT,
      resolution_notes TEXT NOT NULL DEFAULT ''
    );

    CREATE INDEX IF NOT EXISTS idx_license_fraud_hwid ON license_fraud_blocks(blocked_hardware_id, status);
    CREATE INDEX IF NOT EXISTS idx_license_fraud_key ON license_fraud_blocks(attempted_license_key, detected_at DESC);

    CREATE TABLE IF NOT EXISTS member_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      member_id INTEGER NOT NULL,
      receipt_number TEXT NOT NULL UNIQUE,
      payment_method TEXT NOT NULL CHECK(payment_method IN ('bank_transfer', 'pos_card')),
      bank_transfer_last6 TEXT NOT NULL DEFAULT '',
      pos_serial_code TEXT NOT NULL DEFAULT '',
      bank_or_terminal TEXT NOT NULL DEFAULT '',
      amount_ngn INTEGER NOT NULL DEFAULT 0,
      amount_cents INTEGER NOT NULL DEFAULT 0,
      currency TEXT NOT NULL DEFAULT 'NGN',
      billing_cycle TEXT NOT NULL DEFAULT 'monthly',
      plan_name TEXT NOT NULL DEFAULT '',
      facility_type TEXT NOT NULL DEFAULT 'Gym',
      verified_by TEXT NOT NULL,
      confirmation_status TEXT NOT NULL DEFAULT 'pending_confirmation' CHECK(confirmation_status IN ('pending_confirmation', 'confirmed', 'flagged')),
      confirmed_by TEXT,
      confirmed_at TEXT,
      accountant_notes TEXT NOT NULL DEFAULT '',
      email_sent_at TEXT,
      whatsapp_sent_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS retail_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department TEXT NOT NULL CHECK(department IN ('recreational', 'accessories_health')),
      name TEXT NOT NULL,
      created_by TEXT NOT NULL DEFAULT 'System',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(department, name)
    );

    CREATE TABLE IF NOT EXISTS retail_products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      department TEXT NOT NULL CHECK(department IN ('recreational', 'accessories_health')),
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      sub_type TEXT NOT NULL DEFAULT 'general',
      location_id INTEGER NOT NULL,
      quantity_on_hand INTEGER NOT NULL DEFAULT 0,
      reorder_threshold INTEGER NOT NULL DEFAULT 5,
      unit_price_ngn INTEGER NOT NULL DEFAULT 0,
      unit_price_cents INTEGER NOT NULL DEFAULT 0,
      unit_cost_ngn INTEGER NOT NULL DEFAULT 0,
      batch_number TEXT NOT NULL DEFAULT '',
      expiry_date TEXT,
      dosage_or_usage TEXT NOT NULL DEFAULT '',
      requires_otc_acknowledgement INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS retail_sales (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      department TEXT NOT NULL CHECK(department IN ('recreational', 'accessories_health')),
      location_id INTEGER NOT NULL,
      customer_name TEXT NOT NULL DEFAULT 'Walk-In Customer',
      member_code TEXT NOT NULL DEFAULT '',
      payment_method TEXT NOT NULL CHECK(payment_method IN ('cash', 'bank_transfer', 'pos_card')),
      payment_reference TEXT NOT NULL DEFAULT '',
      subtotal_ngn INTEGER NOT NULL DEFAULT 0,
      subtotal_cents INTEGER NOT NULL DEFAULT 0,
      total_cost_ngn INTEGER NOT NULL DEFAULT 0,
      items_count INTEGER NOT NULL DEFAULT 0,
      sold_by_user_id INTEGER,
      sold_by_name TEXT NOT NULL DEFAULT 'Staff',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (location_id) REFERENCES locations(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS retail_sale_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_id INTEGER NOT NULL,
      product_id INTEGER NOT NULL,
      sku TEXT NOT NULL,
      product_name TEXT NOT NULL,
      category TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      unit_price_ngn INTEGER NOT NULL,
      unit_price_cents INTEGER NOT NULL,
      line_total_ngn INTEGER NOT NULL,
      line_total_cents INTEGER NOT NULL,
      unit_cost_ngn INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (sale_id) REFERENCES retail_sales(id) ON DELETE CASCADE,
      FOREIGN KEY (product_id) REFERENCES retail_products(id) ON DELETE RESTRICT
    );

    -- =========================================================================
    -- 3. LOW-LATENCY COVERING & COMPOSITE INDEXES
    -- =========================================================================
    CREATE INDEX IF NOT EXISTS idx_members_serial ON members(serial_code);
    CREATE INDEX IF NOT EXISTS idx_members_fingerprint ON members(fingerprint_template_id);
    CREATE INDEX IF NOT EXISTS idx_members_face ON members(face_vector_id);
    CREATE INDEX IF NOT EXISTS idx_members_qr ON members(qr_secret_token);
    CREATE INDEX IF NOT EXISTS idx_members_status_end ON members(status, subscription_end);
    CREATE INDEX IF NOT EXISTS idx_members_location ON members(location_id);

    CREATE INDEX IF NOT EXISTS idx_access_logs_created ON access_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_access_logs_member_created ON access_logs(member_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_access_logs_decision ON access_logs(decision, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_access_logs_location ON access_logs(location_id, created_at DESC);

    CREATE INDEX IF NOT EXISTS idx_equipment_location_status ON equipment_maintenance(location_id, condition_status);
    CREATE INDEX IF NOT EXISTS idx_alerts_status_created ON security_alerts(status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_notifications_member ON notification_queue(member_id, notification_type);
    CREATE INDEX IF NOT EXISTS idx_rbac_audit_created ON rbac_audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_users_role ON users(role_id);
    CREATE INDEX IF NOT EXISTS idx_facility_schedules_date_loc ON facility_schedules(event_date, location_id);
    CREATE INDEX IF NOT EXISTS idx_inventory_loc_cat ON inventory_items(location_id, category);
    CREATE INDEX IF NOT EXISTS idx_member_payments_member ON member_payments(member_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS commercial_plan_pricing (
      code TEXT PRIMARY KEY CHECK(code IN ('TRAL', 'BASC', 'STND', 'PROF', 'ENTR')),
      name TEXT NOT NULL,
      tier_label TEXT NOT NULL,
      monthly_price_ngn INTEGER NOT NULL DEFAULT 0,
      yearly_price_ngn INTEGER NOT NULL DEFAULT 0,
      lifetime_price_ngn INTEGER NOT NULL DEFAULT 0,
      pricing_summary TEXT NOT NULL,
      capacity_summary TEXT NOT NULL,
      max_branches INTEGER NOT NULL DEFAULT 1,
      max_gates_label TEXT NOT NULL DEFAULT '1',
      max_members_label TEXT NOT NULL DEFAULT '50',
      sort_order INTEGER NOT NULL DEFAULT 1,
      updated_by TEXT NOT NULL DEFAULT 'System',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS license_generator_staff (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      staff_code TEXT NOT NULL UNIQUE,
      role_label TEXT NOT NULL DEFAULT 'License Desk Officer',
      can_issue INTEGER NOT NULL DEFAULT 1,
      can_verify INTEGER NOT NULL DEFAULT 1,
      can_revoke INTEGER NOT NULL DEFAULT 0,
      can_view_fraud INTEGER NOT NULL DEFAULT 1,
      max_plan_code TEXT NOT NULL DEFAULT 'PROF' CHECK(max_plan_code IN ('TRAL', 'BASC', 'STND', 'PROF', 'ENTR')),
      active INTEGER NOT NULL DEFAULT 1,
      assigned_by TEXT NOT NULL DEFAULT 'director@kaylixsoft.com',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS product_order_inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      product_name TEXT NOT NULL DEFAULT 'KaylixSoft AuthShield Gymnastic Pro 3.3.1',
      plan_code TEXT NOT NULL DEFAULT 'PROF',
      billing_cycle TEXT NOT NULL DEFAULT 'yearly',
      quoted_price_ngn INTEGER NOT NULL DEFAULT 0,
      organization_name TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      facility_type TEXT NOT NULL DEFAULT 'Gym / Fitness Club',
      city TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'contacted', 'fulfilled', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_retail_products_dept_loc ON retail_products(department, location_id);
    CREATE INDEX IF NOT EXISTS idx_retail_sales_dept_created ON retail_sales(department, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_retail_sale_items_sale ON retail_sale_items(sale_id);
    CREATE INDEX IF NOT EXISTS idx_gen_staff_email ON license_generator_staff(email);
    CREATE INDEX IF NOT EXISTS idx_product_orders_created ON product_order_inquiries(created_at DESC);
  `);

  runSchemaMigrations();
  seedInitialData();
  seedBiometricSensors();
  seedCardReaders();
  backfillMemberRfidCards();
  seedFacilitySchedules();
  seedInventoryItems();
  seedFrontDeskStaffAccount();
  seedAccountsOfficerAndPayments();
  seedDepartmentStaffAccounts();
  seedRetailCategories();
  seedRetailCatalogAndSales();
  seedCommercialPlanPricingAndStaff();
}

function runSchemaMigrations(): void {
  const planCols = (
    db.prepare('PRAGMA table_info(subscription_plans)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!planCols.includes('monthly_price_ngn')) {
    db.exec('ALTER TABLE subscription_plans ADD COLUMN monthly_price_ngn INTEGER NOT NULL DEFAULT 45000');
  }
  const migratedPlans = db
    .prepare("SELECT value FROM app_meta WHERE key = 'plans_ngn_migrated_v1'")
    .get() as { value: string } | undefined;
  if (!migratedPlans) {
    db.prepare(
      `UPDATE subscription_plans
       SET code = 'BASIC',
           name = 'Basic',
           target_audience = 'For daily individual training & off-peak fitness',
           monthly_price_ngn = 15000,
           monthly_price_cents = 1100,
           duration_days = 30,
           access_zones = 'Main Gym Floor · Free Weights & Cardio · Locker Rooms',
           guest_passes = 1
       WHERE code IN ('ESSENTIAL', 'BASIC')`
    ).run();
    db.prepare(
      `UPDATE subscription_plans
       SET code = 'STANDARD',
           name = 'Standard',
           target_audience = 'For regular athletes & group fitness classes',
           monthly_price_ngn = 30000,
           monthly_price_cents = 2100,
           duration_days = 30,
           access_zones = 'All Gym Floors · Group HIIT & Aerobics · Showers & Lockers',
           guest_passes = 3
       WHERE code IN ('PERFORMANCE', 'STANDARD')`
    ).run();
    db.prepare(
      `UPDATE subscription_plans
       SET code = 'PROFESSIONAL',
           name = 'Professional',
           target_audience = 'For multi-club priority biometric access & recovery',
           monthly_price_ngn = 55000,
           monthly_price_cents = 3900,
           duration_days = 30,
           access_zones = 'All Locations · Priority Turnstile · Sauna, Recovery & Private Locker',
           guest_passes = 6
       WHERE code IN ('EXECUTIVE', 'PROFESSIONAL')`
    ).run();
    db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('plans_ngn_migrated_v1', '1')").run();
  }

  const defaultSettings: Array<[string, string]> = [
    ['organization_name', 'AuthShield Fitness by KaylixSoft'],
    ['facility_type', 'Health and Fitness Club'],
    ['gym_center_address', '24 Admiralty Way, Lekki Phase 1, Lagos, Nigeria'],
    ['gym_center_phone', '+234 803 529 5490'],
    ['support_email', 'support@kaylixsoft.com'],
    ['support_phone', '+234 800 529 5490'],
    ['bank_name', 'Guaranty Trust Bank (GTBank)'],
    ['bank_account_name', 'KaylixSoft AuthShield Fitness Ltd'],
    ['bank_account_number', '0128495731'],
    ['bank_sort_code', '058-152052'],
    ['pos_terminal_id', 'POS-KXS-LAG-01'],
    ['default_currency', 'NGN'],
    ['ngn_usd_rate', '1420'],
    ['expiration_reminder_days', '3'],
    ['strict_overdue_lockout', 'true'],
  ];
  const insSetting = db.prepare(
    'INSERT OR IGNORE INTO system_settings (key, value) VALUES (?, ?)'
  );
  for (const [k, v] of defaultSettings) {
    insSetting.run(k, v);
  }

  const memberCols = (
    db.prepare('PRAGMA table_info(members)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (!memberCols.includes('country')) {
    db.exec("ALTER TABLE members ADD COLUMN country TEXT NOT NULL DEFAULT 'Nigeria'");
  }
  if (!memberCols.includes('state_region')) {
    db.exec("ALTER TABLE members ADD COLUMN state_region TEXT NOT NULL DEFAULT 'Lagos'");
  }
  if (!memberCols.includes('local_province')) {
    db.exec("ALTER TABLE members ADD COLUMN local_province TEXT NOT NULL DEFAULT 'Ikeja'");
  }
  if (!memberCols.includes('pin_customized')) {
    db.exec('ALTER TABLE members ADD COLUMN pin_customized INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberCols.includes('billing_cycle')) {
    db.exec("ALTER TABLE members ADD COLUMN billing_cycle TEXT NOT NULL DEFAULT 'monthly'");
  }
  if (!memberCols.includes('facility_type')) {
    db.exec("ALTER TABLE members ADD COLUMN facility_type TEXT NOT NULL DEFAULT 'Gym'");
  }
  if (!memberCols.includes('available_days')) {
    db.exec(
      "ALTER TABLE members ADD COLUMN available_days TEXT NOT NULL DEFAULT 'Monday, Tuesday, Wednesday, Thursday, Friday, Saturday, Sunday'"
    );
  }
  if (!memberCols.includes('biometrics_enrolled')) {
    db.exec('ALTER TABLE members ADD COLUMN biometrics_enrolled INTEGER NOT NULL DEFAULT 1');
  }
  if (!memberCols.includes('biometrics_enrolled_at')) {
    db.exec('ALTER TABLE members ADD COLUMN biometrics_enrolled_at TEXT');
  }
  if (!memberCols.includes('biometrics_enrolled_by')) {
    db.exec('ALTER TABLE members ADD COLUMN biometrics_enrolled_by TEXT');
  }
  if (!memberCols.includes('weeks_count')) {
    db.exec('ALTER TABLE members ADD COLUMN weeks_count INTEGER NOT NULL DEFAULT 1');
  }
  if (!memberCols.includes('daily_rate_ngn')) {
    db.exec('ALTER TABLE members ADD COLUMN daily_rate_ngn INTEGER NOT NULL DEFAULT 0');
  }
  if (!memberCols.includes('rfid_card_uid')) {
    db.exec("ALTER TABLE members ADD COLUMN rfid_card_uid TEXT NOT NULL DEFAULT ''");
  }

  const paymentCols = (
    db.prepare('PRAGMA table_info(member_payments)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (paymentCols.length > 0) {
    if (!paymentCols.includes('confirmation_status')) {
      db.exec(
        "ALTER TABLE member_payments ADD COLUMN confirmation_status TEXT NOT NULL DEFAULT 'pending_confirmation'"
      );
    }
    if (!paymentCols.includes('confirmed_by')) {
      db.exec('ALTER TABLE member_payments ADD COLUMN confirmed_by TEXT');
    }
    if (!paymentCols.includes('confirmed_at')) {
      db.exec('ALTER TABLE member_payments ADD COLUMN confirmed_at TEXT');
    }
    if (!paymentCols.includes('accountant_notes')) {
      db.exec("ALTER TABLE member_payments ADD COLUMN accountant_notes TEXT NOT NULL DEFAULT ''");
    }
  }

  const invCols = (
    db.prepare('PRAGMA table_info(inventory_items)').all() as Array<{ name: string }>
  ).map((c) => c.name);
  if (invCols.length > 0 && !invCols.includes('created_at')) {
    db.exec("ALTER TABLE inventory_items ADD COLUMN created_at TEXT NOT NULL DEFAULT ''");
    db.exec(
      "UPDATE inventory_items SET created_at = CASE WHEN last_restocked_at IS NOT NULL AND last_restocked_at != '' THEN last_restocked_at ELSE datetime('now') END WHERE created_at = ''"
    );
  }
}

function seedBiometricSensors(): void {
  const existing = (
    db.prepare('SELECT COUNT(*) as c FROM biometric_sensors').get() as { c: number }
  ).c;
  if (existing > 0) return;

  const locs = db
    .prepare('SELECT id, code FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number; code: string }>;
  if (locs.length === 0) return;

  const ins = db.prepare(`
    INSERT OR IGNORE INTO biometric_sensors (
      sensor_code, location_id, gate_label, sensor_type, hardware_model, status,
      sensitivity_threshold, liveness_strictness, anti_spoof_enabled, false_accept_rate,
      avg_match_ms, last_calibrated_at, calibrated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  locs.forEach((loc, idx) => {
    const cleanCode = loc.code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    ins.run(
      `FP-${cleanCode}-01`,
      loc.id,
      'Turnstile A1 — Main Lobby',
      'fingerprint',
      'KaylixBio CapSense Pro X5',
      idx === locs.length - 1 ? 'needs_calibration' : 'online',
      88,
      'high',
      1,
      '0.001%',
      118 + idx * 14,
      minusHoursIso(12 + idx * 18),
      'director@kaylixsoft.com'
    );
    ins.run(
      `FACE-${cleanCode}-01`,
      loc.id,
      'Turnstile A2 — Express Lane',
      'facial',
      'AuthShield TrueDepth IR-3D v4',
      'online',
      92,
      'maximum',
      1,
      '0.0005%',
      165 + idx * 19,
      minusHoursIso(8 + idx * 10),
      'director@kaylixsoft.com'
    );
  });
}

function seedCardReaders(): void {
  const existing = (
    db.prepare('SELECT COUNT(*) as c FROM card_readers').get() as { c: number }
  ).c;
  if (existing > 0) return;

  const locs = db
    .prepare('SELECT id, code FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number; code: string }>;
  if (locs.length === 0) return;

  const ins = db.prepare(`
    INSERT OR IGNORE INTO card_readers (
      reader_code, location_id, gate_label, hardware_model, card_technology,
      connection_interface, port_or_address, uid_format, read_range_cm, encryption_mode,
      buzzer_enabled, led_feedback_enabled, auto_unlock_relay_ms, fallback_pin_allowed,
      status, avg_read_ms, last_configured_at, configured_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  locs.forEach((loc, idx) => {
    const cleanCode = loc.code.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    ins.run(
      `CARD-${cleanCode}-01`,
      loc.id,
      'Turnstile A1 — Main Lobby',
      idx === 0
        ? 'HID iCLASS SE R40 Multi-Tech'
        : idx === 1
          ? 'ZKTeco KR601E RFID/NFC'
          : 'ACR122U-A9 Contactless NFC/RFID',
      idx === 0 ? 'DUAL_FREQ_RFID_NFC' : idx === 1 ? 'MIFARE_13_56MHZ' : 'NFC_ISO14443A',
      idx === 0 ? 'TCP_IP_ETHERNET' : idx === 1 ? 'WIEGAND_26' : 'USB_HID',
      idx === 0 ? `192.168.10.${41 + idx}:4370` : idx === 1 ? 'Wiegand-Ch1 / GPIO-04' : 'USB-HID-PORT-01',
      'HEX_MSB',
      6,
      'AES_128_DESFIRE',
      1,
      1,
      3000,
      1,
      'online',
      38 + idx * 7,
      minusHoursIso(6 + idx * 8),
      'director@kaylixsoft.com'
    );
  });
}

function backfillMemberRfidCards(): void {
  const rows = db
    .prepare("SELECT id, member_code FROM members WHERE rfid_card_uid IS NULL OR TRIM(rfid_card_uid) = ''")
    .all() as Array<{ id: number; member_code: string }>;
  if (rows.length === 0) return;

  const upd = db.prepare('UPDATE members SET rfid_card_uid = ? WHERE id = ?');
  const tx = db.transaction(() => {
    for (const row of rows) {
      const digits = row.member_code.replace(/\D/g, '') || String(1000 + row.id);
      const suffix = ((row.id * 7919 + 4321) % 0xffff).toString(16).toUpperCase().padStart(4, '0');
      upd.run(`RFID-2026-${digits}-${suffix}`, row.id);
    }
  });
  tx();
}

function seedFacilitySchedules(): void {
  const existing = (
    db.prepare('SELECT COUNT(*) as c FROM facility_schedules').get() as { c: number }
  ).c;
  if (existing > 0) return;

  const locs = db
    .prepare('SELECT id, name FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number; name: string }>;
  if (locs.length === 0) return;

  const ins = db.prepare(`
    INSERT INTO facility_schedules (
      location_id, event_type, title, event_date, start_time, end_time,
      assigned_person, zone_label, capacity, booked_count, status, notes, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const templates: Array<{
    dayOffset: number;
    locIdx: number;
    type: 'class' | 'shift' | 'peak_hour';
    title: string;
    start: string;
    end: string;
    person: string;
    zone: string;
    cap: number;
    booked: number;
    status: 'scheduled' | 'in_progress' | 'completed';
    notes: string;
  }> = [
    {
      dayOffset: 0,
      locIdx: 0,
      type: 'peak_hour',
      title: 'Morning Rush Peak Window',
      start: '06:30',
      end: '09:00',
      person: 'Turnstiles A1 & A2 Express Active',
      zone: 'Main Floor & Cardio Deck',
      cap: 120,
      booked: 98,
      status: 'completed',
      notes: 'High commuter check-in traffic; keep both biometric lanes calibrated.',
    },
    {
      dayOffset: 0,
      locIdx: 0,
      type: 'class',
      title: 'HIIT Metabolic Conditioning',
      start: '07:30',
      end: '08:30',
      person: 'Coach Tunde Balogun',
      zone: 'Studio A — Performance Turf',
      cap: 24,
      booked: 21,
      status: 'completed',
      notes: 'Heart-rate interval circuit with kettlebells and assault bikes.',
    },
    {
      dayOffset: 0,
      locIdx: 0,
      type: 'shift',
      title: 'Front Desk & Biometric Gate Shift',
      start: '08:00',
      end: '16:00',
      person: 'David Chen · Maya Lin',
      zone: 'Main Lobby & Reception',
      cap: 2,
      booked: 2,
      status: 'in_progress',
      notes: 'Member onboarding, QR pass issuance, and turnstile oversight.',
    },
    {
      dayOffset: 0,
      locIdx: 1,
      type: 'class',
      title: 'Strength & Olympic Lifting Clinic',
      start: '12:00',
      end: '13:00',
      person: 'Coach Amara Eze',
      zone: 'Free Weights Bay',
      cap: 16,
      booked: 14,
      status: 'scheduled',
      notes: 'Technique coaching on squat and deadlift progressions.',
    },
    {
      dayOffset: 0,
      locIdx: 0,
      type: 'peak_hour',
      title: 'Evening Peak Traffic Surge',
      start: '17:30',
      end: '20:30',
      person: 'Full Floor Supervision Active',
      zone: 'All Training Zones',
      cap: 150,
      booked: 134,
      status: 'scheduled',
      notes: 'Highest daily occupancy window; verify locker access and recovery lounge.',
    },
    {
      dayOffset: 0,
      locIdx: 1,
      type: 'shift',
      title: 'Evening Closing & Equipment Audit',
      start: '16:00',
      end: '22:30',
      person: 'Chidi Nwosu · Sarah Kim',
      zone: 'Westside Club — All Floors',
      cap: 2,
      booked: 2,
      status: 'scheduled',
      notes: 'Run daily treadmill & rack safety inspection before lockup.',
    },
    {
      dayOffset: 1,
      locIdx: 0,
      type: 'class',
      title: 'Sunrise Mobility & Core Yoga',
      start: '07:00',
      end: '08:00',
      person: 'Coach Zainab Bello',
      zone: 'Studio B — Mind & Recovery',
      cap: 20,
      booked: 17,
      status: 'scheduled',
      notes: 'Active recovery flow and joint mobility warm-up.',
    },
    {
      dayOffset: 1,
      locIdx: 1,
      type: 'peak_hour',
      title: 'Evening Rush — Westside Peak',
      start: '17:00',
      end: '20:00',
      person: 'Dual Biometric Express Lanes',
      zone: 'Main Strength & Spin Studio',
      cap: 110,
      booked: 92,
      status: 'scheduled',
      notes: 'Expected 85% floor utilization.',
    },
    {
      dayOffset: 1,
      locIdx: 0,
      type: 'shift',
      title: 'Morning Opening & Sensor Check',
      start: '05:30',
      end: '13:30',
      person: 'Kemi Adeyemi',
      zone: 'Main Lobby & Gate A1',
      cap: 2,
      booked: 2,
      status: 'scheduled',
      notes: 'Verify fingerprint pad calibration prior to 6 AM doors open.',
    },
    {
      dayOffset: 2,
      locIdx: 0,
      type: 'class',
      title: 'Endurance Spin & Tempo Ride',
      start: '18:00',
      end: '19:00',
      person: 'Coach Tunde Balogun',
      zone: 'Cycle Theater',
      cap: 30,
      booked: 27,
      status: 'scheduled',
      notes: '45-minute endurance blocks with cadence intervals.',
    },
    {
      dayOffset: 2,
      locIdx: 2,
      type: 'shift',
      title: 'Executive Lounge Coverage',
      start: '09:00',
      end: '17:00',
      person: 'Elena Rossi',
      zone: 'Airport Hub Reception',
      cap: 2,
      booked: 2,
      status: 'scheduled',
      notes: 'Priority check-in and guest pass verification.',
    },
    {
      dayOffset: 3,
      locIdx: 1,
      type: 'class',
      title: 'Boxing Cardio & Bag Work',
      start: '18:30',
      end: '19:30',
      person: 'Coach Amara Eze',
      zone: 'Combat & Turf Zone',
      cap: 18,
      booked: 16,
      status: 'scheduled',
      notes: 'Gloves and wraps provided at front desk.',
    },
    {
      dayOffset: 3,
      locIdx: 0,
      type: 'peak_hour',
      title: 'Midweek Evening Peak',
      start: '17:30',
      end: '20:00',
      person: 'High Turnstile Volume',
      zone: 'All Floors',
      cap: 140,
      booked: 118,
      status: 'scheduled',
      notes: 'Extra floor coach assigned during peak window.',
    },
    {
      dayOffset: 5,
      locIdx: 0,
      type: 'class',
      title: 'Weekend Athletic Circuit',
      start: '09:30',
      end: '10:45',
      person: 'Coach Tunde Balogun',
      zone: 'Studio A — Performance Turf',
      cap: 28,
      booked: 24,
      status: 'scheduled',
      notes: 'Open to Standard and Professional tier members.',
    },
    {
      dayOffset: 5,
      locIdx: 0,
      type: 'peak_hour',
      title: 'Saturday Late-Morning Peak',
      start: '09:00',
      end: '12:30',
      person: 'Weekend High Attendance',
      zone: 'Main Gym & Group Studios',
      cap: 135,
      booked: 115,
      status: 'scheduled',
      notes: 'Peak weekend window across cardio and turf studios.',
    },
    {
      dayOffset: -1,
      locIdx: 0,
      type: 'class',
      title: 'Functional Core & Kettlebells',
      start: '17:30',
      end: '18:30',
      person: 'Coach Zainab Bello',
      zone: 'Studio A',
      cap: 20,
      booked: 19,
      status: 'completed',
      notes: 'Full attendance logged via mobile QR check-in.',
    },
  ];

  for (const item of templates) {
    const loc = locs[item.locIdx] ?? locs[0];
    ins.run(
      loc.id,
      item.type,
      item.title,
      addDaysIso(item.dayOffset),
      item.start,
      item.end,
      item.person,
      item.zone,
      item.cap,
      item.booked,
      item.status,
      item.notes,
      'director@kaylixsoft.com'
    );
  }
}

function seedInventoryItems(): void {
  const existing = (
    db.prepare('SELECT COUNT(*) as c FROM inventory_items').get() as { c: number }
  ).c;
  if (existing > 0) return;

  const locs = db
    .prepare('SELECT id FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number }>;
  if (locs.length === 0) return;

  const ins = db.prepare(`
    INSERT OR IGNORE INTO inventory_items (
      sku, item_name, category, facility_type, location_id, quantity, reorder_level,
      unit, unit_price_ngn, unit_price_cents, supplier, last_restocked_at, updated_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const items = [
    {
      sku: 'INV-GYM-101',
      name: 'Microfiber Club Towels (Heavyweight)',
      category: 'Amenities',
      facilityType: 'Health and Fitness Club',
      locIdx: 0,
      qty: 140,
      reorder: 40,
      unit: 'towels',
      ngn: 3500,
      cents: 250,
      supplier: 'Apex Club Textiles',
    },
    {
      sku: 'INV-YOG-204',
      name: '6mm Non-Slip Cork Yoga Mats',
      category: 'Studio Gear',
      facilityType: 'Yoga Studio',
      locIdx: 0,
      qty: 18,
      reorder: 15,
      unit: 'mats',
      ngn: 28000,
      cents: 1950,
      supplier: 'ZenForm Studio Supply',
    },
    {
      sku: 'INV-PIL-209',
      name: 'Pilates Reformer Loop & Resistance Set',
      category: 'Studio Gear',
      facilityType: 'Pilates Studio',
      locIdx: 1,
      qty: 6,
      reorder: 10,
      unit: 'sets',
      ngn: 22500,
      cents: 1600,
      supplier: 'CoreAlign Athletics',
    },
    {
      sku: 'INV-SUP-305',
      name: 'Whey Isolate Protein 2kg (Chocolate)',
      category: 'Supplements & Retail',
      facilityType: 'Gym',
      locIdx: 0,
      qty: 24,
      reorder: 12,
      unit: 'tubs',
      ngn: 68000,
      cents: 4800,
      supplier: 'NutriPro Distribution',
    },
    {
      sku: 'INV-SUP-312',
      name: 'Electrolyte Hydration Bottles (500ml)',
      category: 'Supplements & Retail',
      facilityType: 'Fitness Studio',
      locIdx: 1,
      qty: 9,
      reorder: 25,
      unit: 'bottles',
      ngn: 1800,
      cents: 130,
      supplier: 'HydraPulse Beverages',
    },
    {
      sku: 'INV-GRP-401',
      name: '12oz Leather Boxing & Bag Gloves',
      category: 'Training Gear',
      facilityType: 'Group Class Studio',
      locIdx: 1,
      qty: 22,
      reorder: 10,
      unit: 'pairs',
      ngn: 34000,
      cents: 2400,
      supplier: 'ProRing Equipment',
    },
    {
      sku: 'INV-DNC-415',
      name: 'Wireless Studio Instructor Headsets',
      category: 'Audio & Tech',
      facilityType: 'Dance Studio',
      locIdx: 0,
      qty: 4,
      reorder: 5,
      unit: 'units',
      ngn: 85000,
      cents: 6000,
      supplier: 'SoundStage Pro',
    },
    {
      sku: 'INV-PT-502',
      name: 'Heart-Rate Chest Telemetry Straps',
      category: 'Training Gear',
      facilityType: 'Personal Training Studio',
      locIdx: 2,
      qty: 14,
      reorder: 8,
      unit: 'straps',
      ngn: 42000,
      cents: 2950,
      supplier: 'KaylixFit Wearables',
    },
    {
      sku: 'INV-SEC-601',
      name: 'NFC / QR Guest Access Wristbands',
      category: 'Access Hardware',
      facilityType: 'Health and Fitness Club',
      locIdx: 0,
      qty: 260,
      reorder: 75,
      unit: 'bands',
      ngn: 2200,
      cents: 160,
      supplier: 'KaylixSoft Hardware Division',
    },
    {
      sku: 'INV-HYG-701',
      name: 'Antibacterial Equipment Sanitizing Wipes',
      category: 'Hygiene & Care',
      facilityType: 'Gym',
      locIdx: 1,
      qty: 0,
      reorder: 15,
      unit: 'canisters',
      ngn: 6500,
      cents: 460,
      supplier: 'CleanClub Commercial',
    },
  ];

  for (const item of items) {
    const loc = locs[item.locIdx] ?? locs[0];
    ins.run(
      item.sku,
      item.name,
      item.category,
      item.facilityType,
      loc.id,
      item.qty,
      item.reorder,
      item.unit,
      item.ngn,
      item.cents,
      item.supplier,
      minusHoursIso(24),
      'director@kaylixsoft.com'
    );
  }
}

function seedFrontDeskStaffAccount(): void {
  const staffRole = db
    .prepare("SELECT id FROM roles WHERE code = 'front_desk_staff'")
    .get() as { id: number } | undefined;
  if (!staffRole) return;

  const existing = db
    .prepare("SELECT id FROM users WHERE email = 'staff@kaylixsoft.com'")
    .get() as { id: number } | undefined;
  if (existing) return;

  const firstLoc = db
    .prepare('SELECT id FROM locations ORDER BY id ASC LIMIT 1')
    .get() as { id: number } | undefined;

  const inserted = db
    .prepare(
      `INSERT INTO users (
        email, full_name, role_id, member_id, password_hash, pin_hash,
        biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
      ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
    )
    .run(
      'staff@kaylixsoft.com',
      'Kemi Adeyemi',
      staffRole.id,
      hashSecret('Staff#2026'),
      hashSecret('334455'),
      'BIO-STF-KEMI-01',
      'KXS-STF-2026-003',
      'AUTHS-STAFF|STF-003|KEMI',
      JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
    );

  if (firstLoc) {
    db.prepare(
      'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
    ).run(Number(inserted.lastInsertRowid), firstLoc.id);
  }
}

function addDaysIso(offsetDays: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

function minusHoursIso(hoursAgo: number): string {
  const d = new Date(Date.now() - hoursAgo * 3600 * 1000);
  return d.toISOString();
}

function seedInitialData(): void {
  const existingRoles = (db.prepare('SELECT COUNT(*) as c FROM roles').get() as { c: number }).c;
  if (existingRoles > 0) return;

  const insertRole = db.prepare(
    'INSERT INTO roles (code, name, description, hierarchy_level, is_system) VALUES (?, ?, ?, ?, 1)'
  );

  const directorRoleId = Number(
    insertRole.run(
      'director_admin',
      'Director Admin',
      'Full administrative oversight across all gym locations, RBAC policy control, ngrok tunnel management, and encrypted log decryption.',
      100
    ).lastInsertRowid
  );
  const managerRoleId = Number(
    insertRole.run(
      'location_manager',
      'Location Manager',
      'Multi-location or site-scoped operational oversight: attendance reporting, member onboarding, equipment maintenance, and threat triage.',
      70
    ).lastInsertRowid
  );
  const staffRoleId = Number(
    insertRole.run(
      'front_desk_staff',
      'Front Desk Operator',
      'Day-to-day member registration, entrance terminal verification, and equipment inspection logging.',
      40
    ).lastInsertRowid
  );
  const memberRoleId = Number(
    insertRole.run(
      'standard_member',
      'Standard Member',
      'Restricted self-service access to own subscription status, unique mobile QR pass, and personal attendance history.',
      10
    ).lastInsertRowid
  );

  const permissionsList: Array<[string, string, string, string, string]> = [
    ['rbac.manage', 'rbac', 'manage', 'admin', 'Create users, assign roles, modify permission matrices, and audit RBAC events'],
    ['logs.decrypt', 'access_logs', 'decrypt', 'admin', 'Decrypt AES-256-GCM building entry payloads on demand'],
    ['logs.verify_chain', 'access_logs', 'verify', 'admin', 'Run full SHA-256 cryptographic chain integrity verification'],
    ['locations.manage_tunnels', 'locations', 'manage', 'admin', 'Configure ngrok.com remote tunnel endpoints and turnstile hardware'],
    ['sync.manage', 'sync_devices', 'manage', 'admin', 'Trigger encrypted cloud sync across Windows, macOS, Android, and iOS clients'],
    ['reports.multi_location', 'reports', 'read', 'manager', 'Access cross-site attendance, denial analytics, and expiration forecasts'],
    ['members.read', 'members', 'read', 'manager', 'View member directory and subscription standing within authorized sites'],
    ['members.write', 'members', 'write', 'manager', 'Register new members, renew plans, and issue biometric/QR credentials'],
    ['logs.read_metadata', 'access_logs', 'read', 'manager', 'Inspect encrypted access log metadata and gate latency without plaintext decryption'],
    ['maintenance.read', 'maintenance', 'read', 'manager', 'View daily gym equipment inspection logs and maintenance schedules'],
    ['maintenance.write', 'maintenance', 'write', 'manager', 'Record daily equipment inspections and update operational condition'],
    ['alerts.read', 'alerts', 'read', 'manager', 'Monitor real-time threat detection alerts'],
    ['alerts.resolve', 'alerts', 'write', 'manager', 'Acknowledge and resolve security threat alerts'],
    ['notifications.dispatch', 'notifications', 'execute', 'manager', 'Trigger and inspect automated 3-day subscription expiration email queue'],
    ['member.self_read', 'member_portal', 'read', 'member', 'Read own profile, subscription deadline, and biometric enrollment status'],
    ['member.self_qr', 'member_portal', 'read', 'member', 'Generate and display personal signed mobile QR entrance pass'],
    ['member.self_attendance', 'member_portal', 'read', 'member', 'View personal building check-in history only'],
  ];

  const insertPerm = db.prepare(
    'INSERT INTO permissions (code, resource, action, scope_tier, description) VALUES (?, ?, ?, ?, ?)'
  );
  const permIdByCode = new Map<string, number>();
  for (const [code, resource, action, scopeTier, description] of permissionsList) {
    const id = Number(insertPerm.run(code, resource, action, scopeTier, description).lastInsertRowid);
    permIdByCode.set(code, id);
  }

  const assignPerm = db.prepare('INSERT INTO role_permissions (role_id, permission_id) VALUES (?, ?)');
  // Director gets ALL permissions
  for (const permId of permIdByCode.values()) {
    assignPerm.run(directorRoleId, permId);
  }
  // Location Manager gets manager + staff reporting & operations (NOT rbac.manage, logs.decrypt, locations.manage_tunnels)
  const managerPerms = [
    'reports.multi_location',
    'members.read',
    'members.write',
    'logs.read_metadata',
    'logs.verify_chain',
    'maintenance.read',
    'maintenance.write',
    'alerts.read',
    'alerts.resolve',
    'notifications.dispatch',
  ];
  for (const code of managerPerms) {
    assignPerm.run(managerRoleId, permIdByCode.get(code)!);
  }
  // Front Desk gets operational essentials
  const staffPerms = [
    'members.read',
    'members.write',
    'logs.read_metadata',
    'maintenance.read',
    'maintenance.write',
    'alerts.read',
  ];
  for (const code of staffPerms) {
    assignPerm.run(staffRoleId, permIdByCode.get(code)!);
  }
  // Standard Member gets strictly restricted self-service permissions
  const memberPerms = ['member.self_read', 'member.self_qr', 'member.self_attendance'];
  for (const code of memberPerms) {
    assignPerm.run(memberRoleId, permIdByCode.get(code)!);
  }

  // Seed Locations with ngrok.com remote secure tunnels
  const insertLoc = db.prepare(`
    INSERT INTO locations (code, name, city, address, ngrok_url, tunnel_status, active_gates, latency_ms, last_heartbeat)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const loc1 = Number(
    insertLoc.run(
      'KXS-DTN',
      'Downtown Flagship Club',
      'Chicago, IL',
      '420 N Wabash Ave, Suite 200',
      'https://kxs-downtown-gate.ngrok.app',
      'online',
      6,
      14,
      minusHoursIso(0.02)
    ).lastInsertRowid
  );
  const loc2 = Number(
    insertLoc.run(
      'KXS-WST',
      'Westside Performance Lab',
      'Chicago, IL',
      '1185 W Fulton Market',
      'https://kxs-westside-gate.ngrok.app',
      'online',
      4,
      19,
      minusHoursIso(0.05)
    ).lastInsertRowid
  );
  const loc3 = Number(
    insertLoc.run(
      'KXS-APT',
      'O’Hare Executive Fitness',
      'Rosemont, IL',
      '9500 W Bryn Mawr Ave',
      'https://kxs-airport-gate.ngrok.app',
      'degraded',
      3,
      64,
      minusHoursIso(0.35)
    ).lastInsertRowid
  );

  // Seed Subscription Plans (Nigerian market affordable pricing: NGN Primary, USD Secondary)
  const insertPlan = db.prepare(`
    INSERT INTO subscription_plans (code, name, target_audience, monthly_price_ngn, monthly_price_cents, duration_days, access_zones, guest_passes, biometric_enabled)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const planBasic = Number(
    insertPlan.run(
      'BASIC',
      'Basic',
      'For daily individual training & off-peak fitness',
      15000,
      1100,
      30,
      'Main Gym Floor · Free Weights & Cardio · Locker Rooms',
      1,
      1
    ).lastInsertRowid
  );
  const planPro = Number(
    insertPlan.run(
      'STANDARD',
      'Standard',
      'For regular athletes & group fitness classes',
      30000,
      2100,
      30,
      'All Gym Floors · Group HIIT & Aerobics · Showers & Lockers',
      3,
      1
    ).lastInsertRowid
  );
  const planExec = Number(
    insertPlan.run(
      'PROFESSIONAL',
      'Professional',
      'For multi-club priority biometric access & recovery',
      55000,
      3900,
      30,
      'All Locations · Priority Turnstile · Sauna, Recovery & Private Locker',
      6,
      1
    ).lastInsertRowid
  );

  // Seed Members (covering Active, Expiring <= 3 days, Overdue/Expired, Suspended)
  const insertMember = db.prepare(`
    INSERT INTO members (
      member_code, full_name, email, phone, country, state_region, local_province,
      location_id, plan_id, status, subscription_start, subscription_end,
      serial_code, pin_hash, pin_hint, pin_customized,
      fingerprint_template_id, face_vector_id, qr_secret_token, reminder_3day_sent
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
  `);

  const membersSeed = [
    {
      code: 'MEM-1041',
      name: 'Clara Vance',
      email: 'clara.vance@example.com',
      phone: '+1 (312) 555-0141',
      loc: loc1,
      plan: planExec,
      status: 'active',
      start: addDaysIso(-45),
      end: addDaysIso(45),
      serial: 'KXS-2026-1041-EXC',
      pin: '482910',
      fp: 'FP-9A84C2-CLARA',
      face: 'FACE-V4-8821-CLARA',
      reminded: 0,
    },
    {
      code: 'MEM-1042',
      name: 'Marcus Thorne',
      email: 'm.thorne@example.com',
      phone: '+1 (312) 555-0192',
      loc: loc1,
      plan: planPro,
      status: 'expiring_soon',
      start: addDaysIso(-28),
      end: addDaysIso(2),
      serial: 'KXS-2026-1042-PRO',
      pin: '739104',
      fp: 'FP-3D19E7-MARCUS',
      face: 'FACE-V4-4410-MARCUS',
      reminded: 1,
    },
    {
      code: 'MEM-1043',
      name: 'Nadia Okafor',
      email: 'nadia.okafor@example.com',
      phone: '+1 (312) 555-0177',
      loc: loc2,
      plan: planPro,
      status: 'overdue',
      start: addDaysIso(-38),
      end: addDaysIso(-8),
      serial: 'KXS-2026-1043-PRO',
      pin: '551920',
      fp: 'FP-7F22B1-NADIA',
      face: 'FACE-V4-7712-NADIA',
      reminded: 1,
    },
    {
      code: 'MEM-1044',
      name: 'Devon Lindqvist',
      email: 'devon.l@example.com',
      phone: '+1 (312) 555-0134',
      loc: loc2,
      plan: planBasic,
      status: 'expiring_soon',
      start: addDaysIso(-27),
      end: addDaysIso(3),
      serial: 'KXS-2026-1044-ESS',
      pin: '204811',
      fp: 'FP-6C08A9-DEVON',
      face: 'FACE-V4-6190-DEVON',
      reminded: 0,
    },
    {
      code: 'MEM-1045',
      name: 'Priya Subramanian',
      email: 'priya.subra@example.com',
      phone: '+1 (312) 555-0168',
      loc: loc1,
      plan: planExec,
      status: 'active',
      start: addDaysIso(-12),
      end: addDaysIso(78),
      serial: 'KXS-2026-1045-EXC',
      pin: '908312',
      fp: 'FP-2B41D5-PRIYA',
      face: 'FACE-V4-9941-PRIYA',
      reminded: 0,
    },
    {
      code: 'MEM-1046',
      name: 'Tomasz Kowalski',
      email: 't.kowalski@example.com',
      phone: '+1 (312) 555-0129',
      loc: loc3,
      plan: planBasic,
      status: 'overdue',
      start: addDaysIso(-34),
      end: addDaysIso(-4),
      serial: 'KXS-2026-1046-ESS',
      pin: '664120',
      fp: 'FP-8E55F3-TOMASZ',
      face: 'FACE-V4-3305-TOMASZ',
      reminded: 1,
    },
    {
      code: 'MEM-1047',
      name: 'Hannah Alvarez',
      email: 'hannah.alvarez@example.com',
      phone: '+1 (312) 555-0155',
      loc: loc3,
      plan: planPro,
      status: 'expiring_soon',
      start: addDaysIso(-29),
      end: addDaysIso(1),
      serial: 'KXS-2026-1047-PRO',
      pin: '318490',
      fp: 'FP-1A77C4-HANNAH',
      face: 'FACE-V4-5028-HANNAH',
      reminded: 0,
    },
    {
      code: 'MEM-1048',
      name: 'Jordan Brooks',
      email: 'j.brooks@example.com',
      phone: '+1 (312) 555-0183',
      loc: loc2,
      plan: planExec,
      status: 'suspended',
      start: addDaysIso(-20),
      end: addDaysIso(70),
      serial: 'KXS-2026-1048-EXC',
      pin: '812705',
      fp: 'FP-5D93B8-JORDAN',
      face: 'FACE-V4-1194-JORDAN',
      reminded: 0,
    },
  ];

  const memberIds: number[] = [];
  const seededGeo: Array<[string, string, string]> = [
    ['Nigeria', 'Lagos', 'Eti-Osa (Victoria Island / Ikoyi / Lekki)'],
    ['Nigeria', 'FCT Abuja', 'Abuja Municipal (AMAC)'],
    ['Nigeria', 'Rivers', 'Port Harcourt'],
    ['Nigeria', 'Lagos', 'Ikeja'],
    ['United Kingdom', 'Greater London', 'Westminster'],
    ['Nigeria', 'Oyo', 'Ibadan North'],
    ['Nigeria', 'Enugu', 'Enugu North'],
    ['Ghana', 'Greater Accra', 'Accra Metropolitan'],
  ];
  for (let i = 0; i < membersSeed.length; i++) {
    const m = membersSeed[i];
    const [country, stateRegion, localProv] = seededGeo[i] ?? ['Nigeria', 'Lagos', 'Ikeja'];
    const qrToken = generateSignedQrToken(m.code, m.serial);
    const id = Number(
      insertMember.run(
        m.code,
        m.name,
        m.email,
        m.phone,
        country,
        stateRegion,
        localProv,
        m.loc,
        m.plan,
        m.status,
        m.start,
        m.end,
        m.serial,
        hashSecret(m.pin),
        m.pin,
        m.fp,
        m.face,
        qrToken,
        m.reminded
      ).lastInsertRowid
    );
    memberIds.push(id);
  }

  // Seed initial Manager & Standard Member RBAC accounts (Director Admin is claimed via secure first-run setup OR env ADMIN_PASSCODE)
  const insertUser = db.prepare(`
    INSERT INTO users (
      email, full_name, role_id, member_id, password_hash, pin_hash,
      biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
  `);

  const managerUserId = Number(
    insertUser.run(
      'manager@kaylixsoft.com',
      'David Chen',
      managerRoleId,
      null,
      hashSecret('Manager#2026'),
      hashSecret('246810'),
      'BIO-MGR-CHEN-01',
      'KXS-MGR-2026-002',
      'AUTHS-STAFF|MGR-002|CHEN',
      JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
    ).lastInsertRowid
  );
  // Scope Location Manager David Chen to Downtown & Westside only (NOT Airport Hub)
  db.prepare('INSERT INTO user_location_scopes (user_id, location_id) VALUES (?, ?)').run(managerUserId, loc1);
  db.prepare('INSERT INTO user_location_scopes (user_id, location_id) VALUES (?, ?)').run(managerUserId, loc2);

  insertUser.run(
    'clara.vance@example.com',
    'Clara Vance',
    memberRoleId,
    memberIds[0],
    hashSecret('Member#2026'),
    hashSecret('482910'),
    'FP-9A84C2-CLARA',
    'KXS-2026-1041-EXC',
    generateSignedQrToken('MEM-1041', 'KXS-2026-1041-EXC'),
    null
  );

  // Seed AES-256-GCM Encrypted Building Entry Logs with valid SHA-256 hash chain
  const insertLog = db.prepare(`
    INSERT INTO access_logs (
      member_id, member_name_masked, location_id, gate_label, auth_method,
      decision, deny_reason, latency_ms, ciphertext, iv, auth_tag, prev_hash, entry_hash, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const logEntries = [
    {
      memberIdx: 0,
      loc: loc1,
      gate: 'Turnstile A1 — Main Lobby',
      method: 'fingerprint',
      decision: 'GRANTED',
      reason: null,
      latency: 2.4,
      hoursAgo: 7.5,
    },
    {
      memberIdx: 4,
      loc: loc1,
      gate: 'Turnstile A2 — Priority Lane',
      method: 'facial_recognition',
      decision: 'GRANTED',
      reason: null,
      latency: 3.1,
      hoursAgo: 6.2,
    },
    {
      memberIdx: 2,
      loc: loc2,
      gate: 'Turnstile B1 — Fulton Entry',
      method: 'fingerprint',
      decision: 'DENIED',
      reason: 'Subscription overdue (expired 8 days ago)',
      latency: 1.9,
      hoursAgo: 5.1,
    },
    {
      memberIdx: 1,
      loc: loc1,
      gate: 'Turnstile A1 — Main Lobby',
      method: 'qr_mobile',
      decision: 'GRANTED',
      reason: null,
      latency: 2.1,
      hoursAgo: 4.0,
    },
    {
      memberIdx: 5,
      loc: loc3,
      gate: 'Gate C1 — Terminal Concourse',
      method: 'pin_code',
      decision: 'DENIED',
      reason: 'Subscription overdue (expired 4 days ago)',
      latency: 2.8,
      hoursAgo: 3.2,
    },
    {
      memberIdx: 3,
      loc: loc2,
      gate: 'Turnstile B2 — Express Lane',
      method: 'qr_entrance',
      decision: 'GRANTED',
      reason: null,
      latency: 2.0,
      hoursAgo: 2.4,
    },
    {
      memberIdx: 6,
      loc: loc3,
      gate: 'Gate C1 — Terminal Concourse',
      method: 'serial_code',
      decision: 'GRANTED',
      reason: null,
      latency: 2.6,
      hoursAgo: 1.6,
    },
    {
      memberIdx: 7,
      loc: loc2,
      gate: 'Turnstile B1 — Fulton Entry',
      method: 'facial_recognition',
      decision: 'DENIED',
      reason: 'Account suspended by security administration',
      latency: 2.2,
      hoursAgo: 0.7,
    },
    {
      memberIdx: 0,
      loc: loc1,
      gate: 'Turnstile A2 — Priority Lane',
      method: 'fingerprint',
      decision: 'GRANTED',
      reason: null,
      latency: 1.7,
      hoursAgo: 0.3,
    },
  ];

  let prevHash = 'GENESIS_AUTHSHEILD_KAYLIXSOFT_V1';
  for (const entry of logEntries) {
    const m = membersSeed[entry.memberIdx];
    const mId = memberIds[entry.memberIdx];
    const ts = minusHoursIso(entry.hoursAgo);
    const parts = m.name.split(' ');
    const maskedName = `${parts[0]} ${parts[1]?.[0] ?? ''}.`;
    const enc = encryptLogPayload({
      memberId: mId,
      memberCode: m.code,
      fullName: m.name,
      email: m.email,
      serialCode: m.serial,
      authMethod: entry.method,
      gateLabel: entry.gate,
      decision: entry.decision,
      denyReason: entry.reason,
      timestamp: ts,
      sensorConfidence: entry.method === 'fingerprint' || entry.method === 'facial_recognition' ? 0.994 : 1.0,
    });
    const entryHash = computeChainHash(prevHash, enc.ciphertext, ts);
    insertLog.run(
      mId,
      maskedName,
      entry.loc,
      entry.gate,
      entry.method,
      entry.decision,
      entry.reason,
      entry.latency,
      enc.ciphertext,
      enc.iv,
      enc.authTag,
      prevHash,
      entryHash,
      ts
    );
    prevHash = entryHash;
  }

  // Seed Daily Equipment Maintenance Logs
  const insertEquip = db.prepare(`
    INSERT INTO equipment_maintenance (
      asset_code, equipment_name, category, location_id, condition_status,
      last_inspected_at, next_due_at, inspector_name, notes
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertEquip.run(
    'EQ-DTN-01',
    'Woodway 4Front Treadmill #04',
    'Cardio',
    loc1,
    'operational',
    minusHoursIso(2),
    addDaysIso(1),
    'R. Morales',
    'Belt tension calibrated and emergency stop switch verified.'
  );
  insertEquip.run(
    'EQ-DTN-02',
    'Optical Biometric Turnstile A1',
    'Access Hardware',
    loc1,
    'operational',
    minusHoursIso(1.5),
    addDaysIso(1),
    'S. Patel',
    'Capacitive fingerprint lens cleaned; QR optical scanner latency 14ms.'
  );
  insertEquip.run(
    'EQ-WST-05',
    'Keiser Functional Trainer Dual Stack',
    'Strength',
    loc2,
    'needs_service',
    minusHoursIso(18),
    addDaysIso(0),
    'D. Chen',
    'Pneumatic pressure valve showing slight drift above 80 lbs; scheduled technician check.'
  );
  insertEquip.run(
    'EQ-WST-09',
    'Concept2 RowErg #02',
    'Cardio',
    loc2,
    'operational',
    minusHoursIso(3),
    addDaysIso(1),
    'D. Chen',
    'Chain oiled, flywheel dust cleared, PM5 firmware verified.'
  );
  insertEquip.run(
    'EQ-APT-03',
    'Turnstile C1 Facial Camera Module',
    'Access Hardware',
    loc3,
    'needs_service',
    minusHoursIso(26),
    addDaysIso(0),
    'A. Novak',
    'IR illuminator calibration recommended due to lobby glare; ngrok telemetry latency elevated.'
  );
  insertEquip.run(
    'EQ-DTN-11',
    'Eleiko Competition Squat Rack #01',
    'Strength',
    loc1,
    'out_of_service',
    minusHoursIso(5),
    addDaysIso(0),
    'R. Morales',
    'J-cup locking pin replacement ordered; bay locked until hardware swap.'
  );

  // Seed Real-Time Threat Detection Alerts
  const insertAlert = db.prepare(`
    INSERT INTO security_alerts (
      severity, alert_type, location_id, member_id, title, details, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAlert.run(
    'high',
    'EXPIRED_BIOMETRIC_ATTEMPT',
    loc2,
    memberIds[2],
    'Overdue Member Fingerprint Access Blocked',
    'Nadia Okafor (MEM-1043) presented fingerprint FP-7F22B1-NADIA at Turnstile B1 while subscription is 8 days overdue. Turnstile remained locked.',
    'open',
    minusHoursIso(5.1)
  );
  insertAlert.run(
    'critical',
    'SUSPENDED_ACCOUNT_FACIAL_SCAN',
    loc2,
    memberIds[7],
    'Suspended Profile Facial Match at Fulton Entry',
    'Suspended member Jordan Brooks (MEM-1048) triggered facial vector match FACE-V4-1194-JORDAN at Turnstile B1. Security desk notified.',
    'open',
    minusHoursIso(0.7)
  );
  insertAlert.run(
    'medium',
    'TUNNEL_LATENCY_SPIKE',
    loc3,
    null,
    'Elevated ngrok Tunnel Latency — Airport Hub',
    'Encrypted remote access tunnel https://kxs-airport-gate.ngrok.app reported 64ms round-trip latency (threshold 50ms).',
    'acknowledged',
    minusHoursIso(0.4)
  );

  // Seed Automated 3-Day Expiration Email Queue
  const insertNotif = db.prepare(`
    INSERT INTO notification_queue (
      member_id, recipient_email, notification_type, days_remaining,
      subject, body_preview, dispatch_status, scheduled_for, sent_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertNotif.run(
    memberIds[1],
    'm.thorne@example.com',
    'EXPIRATION_3DAY_REMINDER',
    2,
    'Action Required: Your AuthShield Gym Membership Expires in 2 Days',
    'Hello Marcus Thorne, your Performance Pro subscription (KXS-2026-1042-PRO) expires on ' +
      addDaysIso(2) +
      '. Renew before the deadline to keep uninterrupted fingerprint, facial, and QR entrance access.',
    'sent',
    minusHoursIso(12),
    minusHoursIso(11.9)
  );

  // Seed Cross-Platform Encrypted Cloud Sync Devices (Windows 10/11, macOS, Android, iOS)
  const insertSync = db.prepare(`
    INSERT INTO sync_devices (
      device_name, platform, location_id, app_version, encryption_cipher,
      sync_status, last_synced_at, device_fingerprint
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertSync.run(
    'FrontDesk-DTN-Workstation',
    'Windows 11',
    loc1,
    'AuthShield Desktop 4.2.1',
    'AES-256-GCM + TLS 1.3',
    'synced',
    minusHoursIso(0.05),
    'WIN11-DTN-88F2A1'
  );
  insertSync.run(
    'Turnstile-Controller-WST',
    'Windows 10',
    loc2,
    'AuthShield Gate Agent 4.2.0',
    'AES-256-GCM + TLS 1.3',
    'synced',
    minusHoursIso(0.08),
    'WIN10-WST-44C9B3'
  );
  insertSync.run(
    'Director-MacBook-Pro',
    'macOS',
    loc1,
    'AuthShield Studio 4.2.1',
    'AES-256-GCM + TLS 1.3',
    'synced',
    minusHoursIso(0.03),
    'MACOS-DIR-91E0D4'
  );
  insertSync.run(
    'Floor-Inspector-Pixel',
    'Android',
    loc2,
    'AuthShield Mobile 4.2.1',
    'AES-256-GCM + TLS 1.3',
    'synced',
    minusHoursIso(0.12),
    'ANDRD-WST-23A7F6'
  );
  insertSync.run(
    'Executive-iPhone-Pass',
    'iOS',
    loc3,
    'AuthShield Member iOS 4.2.1',
    'AES-256-GCM + TLS 1.3',
    'syncing',
    minusHoursIso(0.25),
    'IOS-APT-77D4E2'
  );

  // Seed initial RBAC Audit Log
  db.prepare(`
    INSERT INTO rbac_audit_logs (actor_user_id, actor_email, actor_role, endpoint, required_permission, decision, details, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    managerUserId,
    'manager@kaylixsoft.com',
    'location_manager',
    'POST /api/logs/3/decrypt',
    'logs.decrypt',
    'DENIED',
    'Location Manager attempted plaintext decryption of AES-256-GCM entry log; restricted to Director Admin.',
    minusHoursIso(1.1)
  );
}

function seedAccountsOfficerAndPayments(): void {
  // 1. Ensure 'accountant' (Accounts Officer) role exists
  let accountantRole = db
    .prepare("SELECT id FROM roles WHERE code = 'accountant'")
    .get() as { id: number } | undefined;

  if (!accountantRole) {
    const ins = db
      .prepare(
        `INSERT INTO roles (code, name, description, hierarchy_level, is_system)
         VALUES ('accountant', 'Accounts Officer', 'Reconciles bank transfer and POS card payment alerts, confirms receipts, and monitors billing standings.', 45, 1)`
      )
      .run();
    accountantRole = { id: Number(ins.lastInsertRowid) };

    const permCodes = ['members.read', 'logs.read_metadata', 'alerts.read'];
    const findPerm = db.prepare('SELECT id FROM permissions WHERE code = ?');
    const insRp = db.prepare(
      'INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)'
    );
    for (const pCode of permCodes) {
      const pRow = findPerm.get(pCode) as { id: number } | undefined;
      if (pRow) insRp.run(accountantRole.id, pRow.id);
    }
  }

  // 2. Seed Accounts Officer demo user (accounts@kaylixsoft.com / Accounts#2026)
  const existingAcc = db
    .prepare("SELECT id FROM users WHERE email = 'accounts@kaylixsoft.com'")
    .get() as { id: number } | undefined;

  if (!existingAcc) {
    const locs = db
      .prepare('SELECT id FROM locations ORDER BY id ASC')
      .all() as Array<{ id: number }>;
    const insUser = db
      .prepare(
        `INSERT INTO users (
          email, full_name, role_id, member_id, password_hash, pin_hash,
          biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
        ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
      )
      .run(
        'accounts@kaylixsoft.com',
        'Bola Ogunleye',
        accountantRole.id,
        hashSecret('Accounts#2026'),
        hashSecret('667788'),
        'BIO-ACC-BOLA-01',
        'KXS-ACC-2026-004',
        'AUTHS-STAFF|ACC-004|BOLA',
        JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
      );
    const accUserId = Number(insUser.lastInsertRowid);
    const insScope = db.prepare(
      'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
    );
    for (const loc of locs) {
      insScope.run(accUserId, loc.id);
    }
  }

  // 3. Seed sample payment alerts if member_payments is empty
  const existingPayments = (
    db.prepare('SELECT COUNT(*) as c FROM member_payments').get() as { c: number }
  ).c;
  if (existingPayments > 0) return;

  const sampleMembers = db
    .prepare(
      `SELECT m.id, m.facility_type, m.billing_cycle, p.name as plan_name, p.monthly_price_ngn, p.monthly_price_cents
       FROM members m
       JOIN subscription_plans p ON p.id = m.plan_id
       ORDER BY m.id ASC
       LIMIT 3`
    )
    .all() as Array<{
    id: number;
    facility_type: string;
    billing_cycle: string;
    plan_name: string;
    monthly_price_ngn: number;
    monthly_price_cents: number;
  }>;

  if (sampleMembers.length === 0) return;

  const insPay = db.prepare(`
    INSERT OR IGNORE INTO member_payments (
      member_id, receipt_number, payment_method, bank_transfer_last6, pos_serial_code,
      bank_or_terminal, amount_ngn, amount_cents, currency, billing_cycle,
      plan_name, facility_type, verified_by, confirmation_status, confirmed_by,
      confirmed_at, accountant_notes, email_sent_at, whatsapp_sent_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const m0 = sampleMembers[0];
  insPay.run(
    m0.id,
    'KXS-RCP-2026-410821',
    'bank_transfer',
    '482910',
    '',
    'GTBank NIP Instant Transfer',
    m0.monthly_price_ngn,
    m0.monthly_price_cents,
    'NGN',
    m0.billing_cycle || 'monthly',
    m0.plan_name,
    m0.facility_type || 'Gym',
    'staff@kaylixsoft.com',
    'pending_confirmation',
    null,
    null,
    '',
    minusHoursIso(1.5),
    minusHoursIso(1.5),
    minusHoursIso(1.5)
  );

  if (sampleMembers[1]) {
    const m1 = sampleMembers[1];
    insPay.run(
      m1.id,
      'KXS-RCP-2026-410955',
      'pos_card',
      '',
      'POS-883419-GTB',
      'POS-KXS-LAG-01 (Front Desk)',
      m1.monthly_price_ngn,
      m1.monthly_price_cents,
      'NGN',
      m1.billing_cycle || 'monthly',
      m1.plan_name,
      m1.facility_type || 'Fitness Studio',
      'manager@kaylixsoft.com',
      'pending_confirmation',
      null,
      null,
      '',
      minusHoursIso(0.8),
      minusHoursIso(0.8),
      minusHoursIso(0.8)
    );
  }

  if (sampleMembers[2]) {
    const m2 = sampleMembers[2];
    insPay.run(
      m2.id,
      'KXS-RCP-2026-410312',
      'bank_transfer',
      '719204',
      '',
      'Zenith Bank Corporate Transfer',
      m2.monthly_price_ngn,
      m2.monthly_price_cents,
      'NGN',
      m2.billing_cycle || 'monthly',
      m2.plan_name,
      m2.facility_type || 'Health and Fitness Club',
      'manager@kaylixsoft.com',
      'confirmed',
      'accounts@kaylixsoft.com',
      minusHoursIso(3.2),
      'Matched with GTBank credit alert SMS & settlement sheet.',
      minusHoursIso(4.0),
      minusHoursIso(4.0),
      minusHoursIso(4.0)
    );
  }
}

function seedRetailCatalogAndSales(): void {
  const existingProducts = (
    db.prepare('SELECT COUNT(*) as c FROM retail_products').get() as { c: number }
  ).c;
  if (existingProducts > 0) return;

  const locs = db
    .prepare('SELECT id FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number }>;
  if (locs.length === 0) return;
  const loc1 = locs[0].id;
  const loc2 = locs[1]?.id ?? loc1;

  const insProd = db.prepare(`
    INSERT INTO retail_products (
      department, sku, name, category, sub_type, location_id,
      quantity_on_hand, reorder_threshold, unit_price_ngn, unit_price_cents, unit_cost_ngn,
      batch_number, expiry_date, dosage_or_usage, requires_otc_acknowledgement, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const nowIso = new Date().toISOString();
  const futureDate = (days: number) =>
    new Date(Date.now() + days * 24 * 3600 * 1000).toISOString().slice(0, 10);

  const productsSeed: Array<[
    'recreational' | 'accessories_health',
    string,
    string,
    string,
    string,
    number,
    number,
    number,
    number,
    number,
    number,
    string,
    string | null,
    string,
    number
  ]> = [
    // RECREATIONAL: DRINKS, SNACKS, SMOOTHIES & LOUNGE
    ['recreational', 'REC-DRK-101', 'HydroCharge Electrolyte Water (750ml)', 'Drinks', 'drink', loc1, 64, 15, 1800, 130, 950, 'BCH-DRK-26A', futureDate(240), 'Serve chilled post-cardio', 0],
    ['recreational', 'REC-DRK-102', 'Zero-Sugar Citrus Energy Drink (330ml)', 'Drinks', 'drink', loc1, 38, 12, 2500, 180, 1400, 'BCH-DRK-26B', futureDate(195), 'Pre-workout caffeine boost', 0],
    ['recreational', 'REC-DRK-103', 'Cold-Pressed Beet & Ginger Recovery Juice', 'Drinks', 'drink', loc2, 14, 10, 3500, 250, 1900, 'BCH-DRK-26C', futureDate(14), 'Keep refrigerated 2-4°C', 0],
    ['recreational', 'REC-SMH-104', 'Double Chocolate Whey Protein Shake (500ml)', 'Smoothies & Shakes', 'drink', loc1, 28, 8, 4500, 320, 2400, 'BCH-SMH-26D', futureDate(3), 'Fresh blended to order · 32g protein', 0],
    ['recreational', 'REC-SMH-105', 'Tropical Matcha & Spinach Recovery Smoothie', 'Smoothies & Shakes', 'drink', loc2, 18, 8, 4200, 300, 2100, 'BCH-SMH-26E', futureDate(3), 'Fresh blended to order · antioxidant', 0],
    ['recreational', 'REC-SNK-201', 'Peanut Butter Crunch Protein Bar (65g)', 'Snacks', 'snack', loc1, 46, 15, 3200, 230, 1850, 'BCH-SNK-26F', futureDate(180), '22g protein · low glycemic', 0],
    ['recreational', 'REC-SNK-202', 'Roasted Almond, Cranberry & Seed Trail Mix', 'Snacks', 'snack', loc1, 9, 12, 2800, 200, 1500, 'BCH-SNK-26G', futureDate(150), 'Resealable 120g pouch', 0],
    ['recreational', 'REC-SNK-203', 'Greek Yogurt & Honey Oat Granola Cup', 'Snacks', 'snack', loc2, 16, 8, 3600, 260, 1950, 'BCH-SNK-26H', futureDate(7), 'Refrigerated high-protein snack', 0],
    ['recreational', 'REC-LNG-301', 'Infrared Sauna & Ice Plunge Lounge Pass', 'Recreational Lounge', 'recreation', loc1, 40, 10, 8500, 600, 1800, 'PASS-LNG-01', null, '45-minute guided thermal recovery session', 0],
    ['recreational', 'REC-LNG-302', 'Table Tennis & Billiards Lounge (1 Hour)', 'Recreational Lounge', 'recreation', loc2, 30, 5, 5000, 350, 800, 'PASS-LNG-02', null, 'Includes paddles/cues & 2 mineral waters', 0],

    // GYM ACCESSORIES & HEALTH / RECOVERY DRUGS (OTC & SUPPLEMENTS)
    ['accessories_health', 'ACC-GYM-401', 'Pro Padded Leather Weightlifting Belt (M/L)', 'Gym Accessories', 'accessory', loc1, 12, 4, 28500, 2000, 17000, 'LOT-ACC-11', null, 'Lumbar stabilization for heavy squats & deadlifts', 0],
    ['accessories_health', 'ACC-GYM-402', 'Heavy-Duty Cotton Lifting Straps (Pair)', 'Gym Accessories', 'accessory', loc1, 24, 6, 9500, 680, 5200, 'LOT-ACC-12', null, 'Reinforced wrist padding for pulling sets', 0],
    ['accessories_health', 'ACC-GYM-403', 'Aluminum Bearing Speed Jump Rope Pro', 'Gym Accessories', 'accessory', loc2, 19, 6, 11500, 820, 6400, 'LOT-ACC-13', null, 'Adjustable 3m steel cable for HIIT & boxing', 0],
    ['accessories_health', 'ACC-GYM-404', 'Insulated 700ml Stainless Shaker Bottle', 'Gym Accessories', 'accessory', loc1, 7, 10, 14000, 990, 8200, 'LOT-ACC-14', null, 'BPA-free leakproof wire whisk bottle', 0],
    ['accessories_health', 'HLT-SUP-501', 'Whey Protein Isolate Tub (1kg Vanilla)', 'Sports Supplements', 'supplement', loc1, 15, 5, 58000, 4100, 41000, 'SUP-WPI-2601', futureDate(320), 'Mix 1 scoop (30g) in 250ml cold water post-training', 0],
    ['accessories_health', 'HLT-SUP-502', 'Micronized Creatine Monohydrate (300g)', 'Sports Supplements', 'supplement', loc1, 21, 6, 26500, 1870, 16500, 'SUP-CRM-2604', futureDate(410), 'Take 5g daily with water or post-workout shake', 0],
    ['accessories_health', 'HLT-DRG-601', 'Menthol & Arnica Deep Muscle Relief Gel (100g)', 'Health & Recovery Drugs (OTC)', 'otc_drug', loc1, 26, 8, 7800, 550, 4300, 'OTC-MRL-882', futureDate(270), 'External topical use only · Apply thin layer 2-3x daily to sore muscles', 1],
    ['accessories_health', 'HLT-DRG-602', 'Oral Rehydration & Electrolyte Recovery Salts (10pk)', 'Health & Recovery Drugs (OTC)', 'otc_drug', loc1, 34, 10, 5400, 380, 2900, 'OTC-ORS-741', futureDate(290), 'Dissolve 1 sachet in 500ml water after heavy sweat/cramping', 1],
    ['accessories_health', 'HLT-DRG-603', 'Magnesium Citrate + Vitamin B6 Cramp Relief (60 Tabs)', 'Health & Recovery Drugs (OTC)', 'otc_drug', loc2, 6, 8, 13500, 950, 8100, 'OTC-MGB-509', futureDate(42), 'Adults: 1-2 tablets daily with meal; do not exceed recommended dose', 1],
    ['accessories_health', 'HLT-FAD-701', 'Elastic Kinesiology Sports Tape & Cold Pack Kit', 'First Aid & Care', 'first_aid', loc2, 18, 6, 8900, 630, 4900, 'FAD-KTP-312', futureDate(520), 'Joint support taping & instant cold compress for sprains', 1],
  ];

  const insertedIds = new Map<string, number>();
  for (const row of productsSeed) {
    const res = insProd.run(...row, nowIso);
    insertedIds.set(row[1], Number(res.lastInsertRowid));
  }

  // Seed realistic sample sales so both Sales Reports show immediate real analytics
  const insSale = db.prepare(`
    INSERT INTO retail_sales (
      receipt_number, department, location_id, customer_name, member_code,
      payment_method, payment_reference, subtotal_ngn, subtotal_cents, total_cost_ngn,
      items_count, sold_by_user_id, sold_by_name, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insSaleItem = db.prepare(`
    INSERT INTO retail_sale_items (
      sale_id, product_id, sku, product_name, category, quantity,
      unit_price_ngn, unit_price_cents, line_total_ngn, line_total_cents, unit_cost_ngn
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();

  const seededSales: Array<{
    receipt: string;
    dept: 'recreational' | 'accessories_health';
    locId: number;
    customer: string;
    memberCode: string;
    method: 'cash' | 'bank_transfer' | 'pos_card';
    ref: string;
    soldBy: string;
    notes: string;
    at: string;
    lines: Array<{ sku: string; qty: number }>;
  }> = [
    {
      receipt: 'KXS-REC-2026-1001',
      dept: 'recreational',
      locId: loc1,
      customer: 'Clara Vance',
      memberCode: 'MEM-1041',
      method: 'pos_card',
      ref: 'POS-REC-88214',
      soldBy: 'Kemi Balogun',
      notes: 'Post-morning HIIT lounge bar order',
      at: hoursAgo(2.2),
      lines: [
        { sku: 'REC-SMH-104', qty: 1 },
        { sku: 'REC-SNK-201', qty: 2 },
      ],
    },
    {
      receipt: 'KXS-REC-2026-1002',
      dept: 'recreational',
      locId: loc1,
      customer: 'Marcus Sterling',
      memberCode: 'MEM-1042',
      method: 'bank_transfer',
      ref: 'TRF-552918',
      soldBy: 'David Chen',
      notes: 'Sauna recovery pass + hydration',
      at: hoursAgo(5.4),
      lines: [
        { sku: 'REC-LNG-301', qty: 1 },
        { sku: 'REC-DRK-101', qty: 2 },
      ],
    },
    {
      receipt: 'KXS-REC-2026-1003',
      dept: 'recreational',
      locId: loc2,
      customer: 'Walk-In Guest (Tunde)',
      memberCode: '',
      method: 'cash',
      ref: 'CASH-DESK-02',
      soldBy: 'David Chen',
      notes: 'Billiards lounge & juice combo',
      at: hoursAgo(27),
      lines: [
        { sku: 'REC-LNG-302', qty: 1 },
        { sku: 'REC-DRK-103', qty: 2 },
        { sku: 'REC-SNK-203', qty: 1 },
      ],
    },
    {
      receipt: 'KXS-HLT-2026-2001',
      dept: 'accessories_health',
      locId: loc1,
      customer: 'Clara Vance',
      memberCode: 'MEM-1041',
      method: 'bank_transfer',
      ref: 'TRF-841029',
      soldBy: 'Kemi Balogun',
      notes: 'Strength gear & creatine starter pack',
      at: hoursAgo(1.6),
      lines: [
        { sku: 'ACC-GYM-402', qty: 1 },
        { sku: 'HLT-SUP-502', qty: 1 },
      ],
    },
    {
      receipt: 'KXS-HLT-2026-2002',
      dept: 'accessories_health',
      locId: loc1,
      customer: 'Daniel Okafor',
      memberCode: 'MEM-1043',
      method: 'pos_card',
      ref: 'POS-HLT-44109',
      soldBy: 'David Chen',
      notes: 'OTC topical muscle relief & rehydration salts',
      at: hoursAgo(4.1),
      lines: [
        { sku: 'HLT-DRG-601', qty: 2 },
        { sku: 'HLT-DRG-602', qty: 1 },
      ],
    },
    {
      receipt: 'KXS-HLT-2026-2003',
      dept: 'accessories_health',
      locId: loc2,
      customer: 'Amina Yusuf',
      memberCode: 'MEM-1044',
      method: 'cash',
      ref: 'CASH-DESK-05',
      soldBy: 'David Chen',
      notes: 'Jump rope + kinesiology care kit',
      at: hoursAgo(31),
      lines: [
        { sku: 'ACC-GYM-403', qty: 1 },
        { sku: 'HLT-FAD-701', qty: 1 },
      ],
    },
  ];

  const prodLookup = new Map(productsSeed.map((p) => [p[1], p]));

  for (const s of seededSales) {
    let subNgn = 0;
    let subCents = 0;
    let totalCost = 0;
    let totalQty = 0;
    for (const ln of s.lines) {
      const p = prodLookup.get(ln.sku)!;
      subNgn += p[8] * ln.qty;
      subCents += p[9] * ln.qty;
      totalCost += p[10] * ln.qty;
      totalQty += ln.qty;
    }
    const saleRes = insSale.run(
      s.receipt,
      s.dept,
      s.locId,
      s.customer,
      s.memberCode,
      s.method,
      s.ref,
      subNgn,
      subCents,
      totalCost,
      totalQty,
      null,
      s.soldBy,
      s.notes,
      s.at
    );
    const saleId = Number(saleRes.lastInsertRowid);
    for (const ln of s.lines) {
      const p = prodLookup.get(ln.sku)!;
      insSaleItem.run(
        saleId,
        insertedIds.get(ln.sku)!,
        ln.sku,
        p[2],
        p[3],
        ln.qty,
        p[8],
        p[9],
        p[8] * ln.qty,
        p[9] * ln.qty,
        p[10]
      );
    }
  }
}

function seedDepartmentStaffAccounts(): void {
  const locs = db
    .prepare('SELECT id FROM locations ORDER BY id ASC')
    .all() as Array<{ id: number }>;

  const deptRoles: Array<{
    code: string;
    name: string;
    description: string;
    email: string;
    fullName: string;
    password: string;
    pin: string;
    bio: string;
    serial: string;
    qr: string;
  }> = [
    {
      code: 'recreational_bar_staff',
      name: 'Recreational Bar Staff',
      description:
        'Manages Recreational Bar drinks, smoothies, snacks, lounge passes, POS sales, stock restocking, and shift sales reports.',
      email: 'bar.staff@kaylixsoft.com',
      fullName: 'Tola Adeyemi',
      password: 'BarStaff#2026',
      pin: '445566',
      bio: 'BIO-BAR-TOLA-01',
      serial: 'KXS-BAR-2026-005',
      qr: 'AUTHS-STAFF|BAR-005|TOLA',
    },
    {
      code: 'accessories_health_staff',
      name: 'Accessories & Health Staff',
      description:
        'Manages gym accessories, sports supplements, OTC recovery remedies, batch expiry tracking, dispensing POS, and health counter sales reports.',
      email: 'health.staff@kaylixsoft.com',
      fullName: 'Adaeze Nwosu',
      password: 'HealthStaff#2026',
      pin: '556677',
      bio: 'BIO-HLT-ADA-01',
      serial: 'KXS-HLT-2026-006',
      qr: 'AUTHS-STAFF|HLT-006|ADA',
    },
  ];

  const insScope = db.prepare(
    'INSERT OR IGNORE INTO user_location_scopes (user_id, location_id) VALUES (?, ?)'
  );

  for (const cfg of deptRoles) {
    let roleRow = db
      .prepare('SELECT id FROM roles WHERE code = ?')
      .get(cfg.code) as { id: number } | undefined;

    if (!roleRow) {
      const insRole = db
        .prepare(
          `INSERT INTO roles (code, name, description, hierarchy_level, is_system)
           VALUES (?, ?, ?, 32, 1)`
        )
        .run(cfg.code, cfg.name, cfg.description);
      roleRow = { id: Number(insRole.lastInsertRowid) };
    }

    const existingUser = db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(cfg.email) as { id: number } | undefined;

    if (!existingUser) {
      const insUser = db
        .prepare(
          `INSERT INTO users (
            email, full_name, role_id, member_id, password_hash, pin_hash,
            biometric_token, serial_key, qr_login_token, status, dashboard_layout_json
          ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, 'active', ?)`
        )
        .run(
          cfg.email,
          cfg.fullName,
          roleRow.id,
          hashSecret(cfg.password),
          hashSecret(cfg.pin),
          cfg.bio,
          cfg.serial,
          cfg.qr,
          JSON.stringify(DEFAULT_DASHBOARD_LAYOUT)
        );
      const userId = Number(insUser.lastInsertRowid);
      for (const loc of locs) {
        insScope.run(userId, loc.id);
      }
    }
  }
}

function seedRetailCategories(): void {
  const defaults: Array<[string, string]> = [
    ['recreational', 'Drinks'],
    ['recreational', 'Smoothies & Shakes'],
    ['recreational', 'Snacks'],
    ['recreational', 'Recreational Lounge'],
    ['accessories_health', 'Gym Accessories'],
    ['accessories_health', 'Sports Supplements'],
    ['accessories_health', 'Health & Recovery Drugs (OTC)'],
    ['accessories_health', 'First Aid & Care'],
  ];

  const ins = db.prepare(
    `INSERT OR IGNORE INTO retail_categories (department, name, created_by) VALUES (?, ?, 'System')`
  );
  for (const [dept, name] of defaults) {
    ins.run(dept, name);
  }

  const existingProductCats = db
    .prepare('SELECT DISTINCT department, category FROM retail_products')
    .all() as Array<{ department: string; category: string }>;
  for (const row of existingProductCats) {
    if (row.category && row.category.trim()) {
      ins.run(row.department, row.category.trim());
    }
  }
}

function seedCommercialPlanPricingAndStaff(): void {
  const defaultPlans = [
    {
      code: 'TRAL',
      name: 'Free Trial (TRAL)',
      tierLabel: 'Trial',
      monthly: 0,
      yearly: 0,
      lifetime: 0,
      pricingSummary: '14-Day Full Evaluation · ₦0',
      capacitySummary:
        '1 Turnstile Gate, 2 Staff PCs, 50 Members max, Biometric / RFID Card / QR / PIN Entry.',
      maxBranches: 1,
      maxGates: '1',
      maxMembers: '50',
      sortOrder: 1,
    },
    {
      code: 'BASC',
      name: 'Basic (BASC)',
      tierLabel: 'Basic',
      monthly: 10000,
      yearly: 100000,
      lifetime: 220000,
      pricingSummary: '₦10,000/mo · ₦100k/yr · ₦220k life',
      capacitySummary:
        '2 Turnstile Gates, 3 Staff PCs, 300 Members max, Accounts Portal, Inventory & Director Remote Tunnel.',
      maxBranches: 1,
      maxGates: '2',
      maxMembers: '300',
      sortOrder: 2,
    },
    {
      code: 'STND',
      name: 'Standard (STND)',
      tierLabel: 'Standard',
      monthly: 25000,
      yearly: 250000,
      lifetime: 450000,
      pricingSummary: '₦25,000/mo · ₦250k/yr · ₦450k life',
      capacitySummary:
        '6 Turnstile Gates, 10 Staff Workstations, 1,500 Members max, /staff Recreational Bar & Accessories POS + Cloud Sync.',
      maxBranches: 1,
      maxGates: '6',
      maxMembers: '1500',
      sortOrder: 3,
    },
    {
      code: 'PROF',
      name: 'Professional (PROF)',
      tierLabel: 'Professional',
      monthly: 40000,
      yearly: 400000,
      lifetime: 750000,
      pricingSummary: '₦40,000/mo · ₦400k/yr · ₦750k life',
      capacitySummary:
        '16 Turnstile Gates, Unlimited Staff, Unlimited Members, Up to 4 Branches + ngrok Multi-Site Oversight.',
      maxBranches: 4,
      maxGates: '16',
      maxMembers: 'Unlimited',
      sortOrder: 4,
    },
    {
      code: 'ENTR',
      name: 'Enterprise (ENTR)',
      tierLabel: 'Enterprise',
      monthly: 55000,
      yearly: 550000,
      lifetime: 1000000,
      pricingSummary: '₦55,000/mo · ₦550k/yr · ₦1,000,000 life',
      capacitySummary:
        'Unlimited Turnstile Gates & Workstations, Unlimited Members, Up to 10+ Branches + HQ Satellite Sync.',
      maxBranches: 10,
      maxGates: 'Unlimited',
      maxMembers: 'Unlimited',
      sortOrder: 5,
    },
  ];

  const insPlan = db.prepare(
    `INSERT OR IGNORE INTO commercial_plan_pricing (
      code, name, tier_label, monthly_price_ngn, yearly_price_ngn, lifetime_price_ngn,
      pricing_summary, capacity_summary, max_branches, max_gates_label, max_members_label, sort_order
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  for (const p of defaultPlans) {
    insPlan.run(
      p.code,
      p.name,
      p.tierLabel,
      p.monthly,
      p.yearly,
      p.lifetime,
      p.pricingSummary,
      p.capacitySummary,
      p.maxBranches,
      p.maxGates,
      p.maxMembers,
      p.sortOrder
    );
  }

  // Seed default assigned staff for /page-kaylixsoft-authshield-5262/staff
  const defaultStaffEmails: Array<{
    email: string;
    code: string;
    label: string;
    canRevoke: number;
    maxPlan: string;
  }> = [
    {
      email: 'manager@kaylixsoft.com',
      code: 'GEN-STF-001',
      label: 'Senior Licensing Manager',
      canRevoke: 1,
      maxPlan: 'ENTR',
    },
    {
      email: 'staff@kaylixsoft.com',
      code: 'GEN-STF-002',
      label: 'License Desk Officer',
      canRevoke: 0,
      maxPlan: 'PROF',
    },
  ];

  const insStaff = db.prepare(
    `INSERT OR IGNORE INTO license_generator_staff (
      user_id, full_name, email, staff_code, role_label, can_issue, can_verify, can_revoke, can_view_fraud, max_plan_code, active, assigned_by
    ) VALUES (?, ?, ?, ?, ?, 1, 1, ?, 1, ?, 1, 'director@kaylixsoft.com')`
  );

  for (const st of defaultStaffEmails) {
    const u = db
      .prepare('SELECT id, full_name, email FROM users WHERE email = ?')
      .get(st.email) as { id: number; full_name: string; email: string } | undefined;
    if (u) {
      insStaff.run(u.id, u.full_name, u.email, st.code, st.label, st.canRevoke, st.maxPlan);
    }
  }
}



