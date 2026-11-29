export type RoleCode =
  | 'director_admin'
  | 'location_manager'
  | 'front_desk_staff'
  | 'accountant'
  | 'recreational_bar_staff'
  | 'accessories_health_staff'
  | 'standard_member'
  | (string & {});

export const FACILITY_TYPES = [
  'Gym',
  'Yoga Studio',
  'Fitness Studio',
  'Health and Fitness Club',
  'Pilates Studio',
  'Dance Studio',
  'Group Class Studio',
  'Personal Training Studio',
] as const;

export type FacilityType = (typeof FACILITY_TYPES)[number];

export const WEEK_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
] as const;

export type WeekDay = (typeof WEEK_DAYS)[number];

export interface WidgetConfig {
  id: string;
  title: string;
  visible: boolean;
  span: 1 | 2;
}

export interface UserProfile {
  id: number;
  email: string;
  fullName: string;
  roleCode: RoleCode;
  roleName: string;
  hierarchyLevel: number;
  memberId: number | null;
  permissions: string[];
  scopedLocationIds: number[] | 'ALL';
  dashboardLayout: WidgetConfig[];
  credentials: {
    biometricToken: string;
    serialKey: string;
    qrLoginToken: string;
  };
}

export interface SubscriptionPlan {
  id: number;
  code: string;
  name: string;
  target_audience: string;
  monthly_price_ngn: number;
  monthly_price_cents: number;
  duration_days: number;
  access_zones: string;
  guest_passes: number;
  biometric_enabled: number;
}

export interface MemberRecord {
  id: number;
  member_code: string;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  state_region: string;
  local_province: string;
  location_id: number;
  location_name: string;
  plan_id: number;
  plan_name: string;
  facility_type?: string;
  available_days?: string;
  billing_cycle?: 'weekly' | 'monthly' | 'quarterly';
  monthly_price_ngn?: number;
  monthly_price_cents?: number;
  status: 'active' | 'expiring_soon' | 'overdue' | 'suspended';
  subscription_start: string;
  subscription_end: string;
  serial_code: string;
  pin_hint: string;
  pin_customized?: number;
  fingerprint_template_id: string;
  face_vector_id: string;
  qr_secret_token: string;
  rfid_card_uid?: string;
  reminder_3day_sent: number;
  biometrics_enrolled?: number;
  biometrics_enrolled_at?: string | null;
  biometrics_enrolled_by?: string | null;
  weeks_count?: number;
  daily_rate_ngn?: number;
  latest_payment_id?: number | null;
  latest_payment_status?: 'pending_confirmation' | 'confirmed' | 'flagged' | null;
  latest_payment_receipt?: string | null;
}

export interface GymLocation {
  id: number;
  code: string;
  name: string;
  city: string;
  address: string;
  ngrok_url: string;
  tunnel_status: 'online' | 'degraded' | 'offline';
  active_gates: number;
  latency_ms: number;
  last_heartbeat: string;
  sync_version: string;
}

export type CardTechnology =
  | 'RFID_125KHZ'
  | 'MIFARE_13_56MHZ'
  | 'NFC_ISO14443A'
  | 'MAGSTRIPE_ISO7811'
  | 'DUAL_FREQ_RFID_NFC';

export type CardConnectionInterface =
  | 'USB_HID'
  | 'WIEGAND_26'
  | 'WIEGAND_34'
  | 'RS485_OSDP'
  | 'TCP_IP_ETHERNET'
  | 'SERIAL_COM';

export type CardUidFormat = 'HEX_MSB' | 'HEX_LSB' | 'DECIMAL_10' | 'WIEGAND_FC_CN';
export type CardEncryptionMode = 'AES_128_DESFIRE' | 'MIFARE_CRYPTO1' | 'PLAIN_UID_ONLY';

export interface CardReaderDevice {
  id: number;
  reader_code: string;
  location_id: number;
  location_name: string;
  location_code: string;
  gate_label: string;
  hardware_model: string;
  card_technology: CardTechnology;
  connection_interface: CardConnectionInterface;
  port_or_address: string;
  uid_format: CardUidFormat;
  read_range_cm: number;
  encryption_mode: CardEncryptionMode;
  buzzer_enabled: number;
  led_feedback_enabled: number;
  auto_unlock_relay_ms: number;
  fallback_pin_allowed: number;
  status: 'online' | 'needs_calibration' | 'offline';
  avg_read_ms: number;
  last_configured_at: string;
  configured_by: string;
}

export interface EncryptedAccessLog {
  id: number;
  member_id: number | null;
  member_name_masked: string;
  location_id: number;
  location_name: string;
  gate_label: string;
  auth_method: string;
  decision: 'GRANTED' | 'DENIED';
  deny_reason: string | null;
  latency_ms: number;
  ciphertext: string;
  iv: string;
  auth_tag: string;
  prev_hash: string;
  entry_hash: string;
  created_at: string;
}

export interface EquipmentItem {
  id: number;
  asset_code: string;
  equipment_name: string;
  category: string;
  location_id: number;
  location_name: string;
  condition_status: 'operational' | 'needs_service' | 'out_of_service';
  last_inspected_at: string;
  next_due_at: string;
  inspector_name: string;
  notes: string;
}

export interface SecurityAlert {
  id: number;
  severity: 'critical' | 'high' | 'medium' | 'low';
  alert_type: string;
  location_id: number;
  location_name: string;
  member_id: number | null;
  title: string;
  details: string;
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
  resolved_at: string | null;
}

export interface ExpirationNotification {
  id: number;
  member_id: number;
  member_name: string;
  member_code: string;
  location_name: string;
  recipient_email: string;
  notification_type: string;
  days_remaining: number;
  subscription_end: string;
  subject: string;
  body_preview: string;
  dispatch_status: 'queued' | 'sent' | 'failed';
  scheduled_for: string;
  sent_at: string | null;
}

export interface SyncDevice {
  id: number;
  device_name: string;
  platform: 'Windows 11' | 'Windows 10' | 'macOS' | 'Android' | 'iOS';
  location_id: number;
  location_name: string;
  app_version: string;
  encryption_cipher: string;
  sync_status: 'synced' | 'syncing' | 'offline';
  last_synced_at: string;
  device_fingerprint: string;
}

export interface RbacRole {
  id: number;
  code: RoleCode;
  name: string;
  description: string;
  hierarchy_level: number;
  permissionIds: number[];
}

export interface RbacPermission {
  id: number;
  code: string;
  resource: string;
  action: string;
  scope_tier: 'admin' | 'manager' | 'member';
  description: string;
}

export interface RbacUserRow {
  id: number;
  email: string;
  full_name: string;
  status: string;
  role_id: number;
  role_code: RoleCode;
  role_name: string;
  hierarchy_level: number;
  biometric_token: string;
  serial_key: string;
  locationScopes: Array<{ location_id: number; location_name: string; location_code: string }>;
}

export interface RbacAuditLog {
  id: number;
  actor_email: string;
  actor_role: string;
  endpoint: string;
  required_permission: string;
  decision: 'GRANTED' | 'DENIED';
  details: string;
  created_at: string;
}

export interface MultiLocationReportSite {
  id: number;
  code: string;
  name: string;
  city: string;
  ngrok_url: string;
  tunnel_status: string;
  latency_ms: number;
  activeMembers: number;
  overdueMembers: number;
  expiringSoon: number;
  grantedEntries: number;
  deniedEntries: number;
  openAlerts: number;
  maintenanceFlagged: number;
}

export type ScheduleEventType = 'class' | 'shift' | 'peak_hour';

export interface FacilityScheduleEvent {
  id: number;
  location_id: number;
  location_name: string;
  location_code?: string;
  event_type: ScheduleEventType;
  title: string;
  event_date: string;
  start_time: string;
  end_time: string;
  assigned_person: string;
  zone_label: string;
  capacity: number;
  booked_count: number;
  status: 'scheduled' | 'in_progress' | 'completed' | 'cancelled';
  notes: string;
  created_by: string;
  created_at: string;
}

export interface HourlyTrafficPoint {
  hour: number;
  label: string;
  loggedCheckIns: number;
  scheduledLoad: number;
  isPeakWindow: boolean;
}

export interface InventoryItem {
  id: number;
  sku: string;
  item_name: string;
  category: string;
  facility_type: string;
  location_id: number;
  location_name: string;
  quantity: number;
  reorder_level: number;
  unit: string;
  unit_price_ngn: number;
  unit_price_cents: number;
  supplier: string;
  created_at?: string;
  last_restocked_at: string;
  updated_by: string;
}

export interface InventoryMovement {
  id: number;
  item_id: number;
  sku: string;
  item_name: string;
  location_id: number;
  location_name: string;
  movement_type: 'registration' | 'restock' | 'deduction' | 'threshold_update';
  quantity_delta: number;
  resulting_quantity: number;
  notes: string;
  recorded_at: string;
  performed_by: string;
}

export type PaymentMethodType = 'bank_transfer' | 'pos_card';

export interface MemberPaymentRecord {
  id: number;
  member_id: number;
  receipt_number: string;
  payment_method: PaymentMethodType;
  bank_transfer_last6: string;
  pos_serial_code: string;
  bank_or_terminal: string;
  amount_ngn: number;
  amount_cents: number;
  currency: 'NGN' | 'USD';
  billing_cycle: 'weekly' | 'monthly' | 'quarterly';
  plan_name: string;
  facility_type: string;
  verified_by: string;
  confirmation_status: 'pending_confirmation' | 'confirmed' | 'flagged';
  confirmed_by: string | null;
  confirmed_at: string | null;
  accountant_notes: string;
  email_sent_at: string | null;
  whatsapp_sent_at: string | null;
  created_at: string;
  member_code?: string;
  member_name?: string;
  member_email?: string;
  member_phone?: string;
  location_id?: number;
  location_name?: string;
  location_code?: string;
}

export interface GymBillingDetails {
  organizationName: string;
  facilityType: string;
  gymCenterAddress: string;
  gymCenterPhone: string;
  supportEmail: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankSortCode: string;
  posTerminalId: string;
  defaultCurrency: 'NGN' | 'USD';
}

export interface MemberConfirmationPayload {
  receiptNumber: string;
  verifiedAt: string;
  paymentMethod: PaymentMethodType;
  paymentMethodLabel: string;
  paymentReference: string;
  bankOrTerminal: string;
  amountNgn: number;
  amountCents: number;
  currency: 'NGN' | 'USD';
  emailRecipient: string;
  emailStatus: 'sent' | 'pending';
  emailSentAt: string | null;
  emailSubject: string;
  emailBody: string;
  whatsappPhone: string;
  whatsappStatus: 'sent' | 'pending';
  whatsappSentAt: string | null;
  whatsappMessage: string;
  whatsappUrl: string;
  paymentId?: number;
  accountsStatus?: 'pending_confirmation' | 'confirmed' | 'flagged';
  confirmedBy?: string | null;
  confirmedAt?: string | null;
  weeksCount?: number;
  dailyRateNgn?: number;
  scheduledDaysCount?: number;
}

export type RetailDepartment = 'recreational' | 'accessories_health';
export type RetailPaymentMethod = 'cash' | 'bank_transfer' | 'pos_card';

export interface RetailProduct {
  id: number;
  department: RetailDepartment;
  sku: string;
  name: string;
  category: string;
  sub_type: string;
  location_id: number;
  location_name: string;
  quantity_on_hand: number;
  reorder_threshold: number;
  unit_price_ngn: number;
  unit_price_cents: number;
  unit_cost_ngn: number;
  batch_number: string;
  expiry_date: string | null;
  dosage_or_usage: string;
  requires_otc_acknowledgement: number;
  updated_at: string;
}

export interface RetailSaleItem {
  id: number;
  sale_id: number;
  product_id: number;
  sku: string;
  product_name: string;
  category: string;
  quantity: number;
  unit_price_ngn: number;
  unit_price_cents: number;
  line_total_ngn: number;
  line_total_cents: number;
  unit_cost_ngn: number;
}

export interface RetailSaleRecord {
  id: number;
  receipt_number: string;
  department: RetailDepartment;
  location_id: number;
  location_name: string;
  customer_name: string;
  member_code: string;
  payment_method: RetailPaymentMethod;
  payment_reference: string;
  subtotal_ngn: number;
  subtotal_cents: number;
  total_cost_ngn: number;
  items_count: number;
  sold_by_name: string;
  notes: string;
  created_at: string;
  items: RetailSaleItem[];
}

export interface RetailCategoryRecord {
  id: number;
  department: RetailDepartment;
  name: string;
  created_by: string;
  productCount: number;
}

export interface RetailBulkUploadResult {
  department: RetailDepartment;
  fileName: string;
  insertedCount: number;
  updatedCount: number;
  skippedCount: number;
  createdCategories: string[];
  warnings: string[];
}

export interface RetailSalesReportResponse {
  department: RetailDepartment;
  range: 'today' | '7d' | '30d' | 'all';
  summary: {
    totalRevenueNgn: number;
    totalRevenueCents: number;
    totalCostNgn: number;
    grossProfitNgn: number;
    grossMarginPct?: number;
    transactionCount: number;
    totalUnitsSold: number;
    averageOrderNgn: number;
  };
  byCategory: Array<{
    category: string;
    unitsSold: number;
    revenueNgn: number;
    revenueCents: number;
  }>;
  byPaymentMethod: Array<{
    paymentMethod: RetailPaymentMethod;
    transactions: number;
    revenueNgn: number;
    revenueCents: number;
  }>;
  byStaff?: Array<{
    staffName: string;
    transactions: number;
    unitsSold: number;
    revenueNgn: number;
    revenueCents: number;
  }>;
  topProducts: Array<{
    productName: string;
    sku: string;
    category: string;
    unitsSold: number;
    revenueNgn: number;
    revenueCents: number;
  }>;
  sales: RetailSaleRecord[];
}

