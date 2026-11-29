import React, { useEffect, useRef, useState } from 'react';
import {
  Fingerprint,
  ScanFace,
  CreditCard,
  Activity,
  Save,
  Check,
  AlertTriangle,
  Camera,
  CameraOff,
  Sliders,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  CardConnectionInterface,
  CardEncryptionMode,
  CardReaderDevice,
  CardTechnology,
  CardUidFormat,
} from '../types';

interface BiometricSensor {
  id: number;
  sensor_code: string;
  location_id: number;
  location_name: string;
  location_code: string;
  gate_label: string;
  sensor_type: 'fingerprint' | 'facial';
  hardware_model: string;
  status: 'online' | 'needs_calibration' | 'offline';
  sensitivity_threshold: number;
  liveness_strictness: 'standard' | 'high' | 'maximum';
  anti_spoof_enabled: number;
  false_accept_rate: string;
  avg_match_ms: number;
  last_calibrated_at: string;
  calibrated_by: string;
}

interface SensorTestResult {
  sensorId: number;
  sensorCode: string;
  passed: boolean;
  confidenceScore: number;
  thresholdUsed: number;
  latencyMs: number;
  dbLookupMs?: number;
  enrolledTemplatesChecked?: number;
  signalQuality: string;
  livenessResult: string;
  testedAt: string;
}

interface CardReaderTestResult {
  readerId: number;
  readerCode: string;
  passed: boolean;
  latencyMs: number;
  rfSignalStrength: string;
  interfaceHandshake: string;
  cardsIndexed: number;
  testedAt: string;
}

interface BranchOption {
  id: number;
  code: string;
  name: string;
  city: string;
}

const CARD_TECHNOLOGY_OPTIONS: Array<{ value: CardTechnology; label: string }> = [
  { value: 'DUAL_FREQ_RFID_NFC', label: 'Dual-Frequency RFID + NFC (125 kHz + 13.56 MHz)' },
  { value: 'MIFARE_13_56MHZ', label: '13.56 MHz MIFARE Classic / DESFire' },
  { value: 'NFC_ISO14443A', label: 'NFC ISO-14443A Contactless' },
  { value: 'RFID_125KHZ', label: '125 kHz Proximity RFID (EM4100 / HID Prox)' },
  { value: 'MAGSTRIPE_ISO7811', label: 'Magnetic Stripe Reader (ISO-7811 Track 1/2/3)' },
];

const CONNECTION_INTERFACE_OPTIONS: Array<{ value: CardConnectionInterface; label: string }> = [
  { value: 'TCP_IP_ETHERNET', label: 'TCP/IP Ethernet Controller' },
  { value: 'WIEGAND_26', label: 'Wiegand-26 Bit Turnstile Bus' },
  { value: 'WIEGAND_34', label: 'Wiegand-34 Bit Turnstile Bus' },
  { value: 'USB_HID', label: 'USB HID Keyboard Wedge (Plug & Play)' },
  { value: 'RS485_OSDP', label: 'RS-485 OSDP v2 Encrypted Bus' },
  { value: 'SERIAL_COM', label: 'Serial RS-232 COM Port' },
];

const UID_FORMAT_OPTIONS: Array<{ value: CardUidFormat; label: string }> = [
  { value: 'HEX_MSB', label: 'Hexadecimal MSB (Standard)' },
  { value: 'HEX_LSB', label: 'Hexadecimal LSB (Reversed)' },
  { value: 'DECIMAL_10', label: '10-Digit Decimal (8H10D)' },
  { value: 'WIEGAND_FC_CN', label: 'Wiegand Facility + Card Number' },
];

const ENCRYPTION_OPTIONS: Array<{ value: CardEncryptionMode; label: string }> = [
  { value: 'AES_128_DESFIRE', label: 'AES-128 DESFire EV2/EV3 (Recommended)' },
  { value: 'MIFARE_CRYPTO1', label: 'MIFARE Crypto1 Sector Auth' },
  { value: 'PLAIN_UID_ONLY', label: 'Plain Card UID (Legacy Prox / Magstripe)' },
];

export const BiometricCalibrationPanel: React.FC = () => {
  const [isDirector, setIsDirector] = useState(false);
  const [sensors, setSensors] = useState<BiometricSensor[]>([]);
  const [cardReaders, setCardReaders] = useState<CardReaderDevice[]>([]);
  const [locations, setLocations] = useState<BranchOption[]>([]);
  const [filterType, setFilterType] = useState<'all' | 'fingerprint' | 'facial' | 'card_reader'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [savingId, setSavingId] = useState<number | null>(null);
  const [testingId, setTestingId] = useState<number | null>(null);
  const [testResults, setTestResults] = useState<Record<number, SensorTestResult>>({});

  // Card reader state
  const [savingReaderId, setSavingReaderId] = useState<number | null>(null);
  const [testingReaderId, setTestingReaderId] = useState<number | null>(null);
  const [deletingReaderId, setDeletingReaderId] = useState<number | null>(null);
  const [readerTestResults, setReaderTestResults] = useState<Record<number, CardReaderTestResult>>({});
  const [showAddReader, setShowAddReader] = useState(false);
  const [addingReader, setAddingReader] = useState(false);
  const [newReader, setNewReader] = useState<{
    locationId: number;
    gateLabel: string;
    hardwareModel: string;
    cardTechnology: CardTechnology;
    connectionInterface: CardConnectionInterface;
    portOrAddress: string;
    uidFormat: CardUidFormat;
    readRangeCm: number;
    encryptionMode: CardEncryptionMode;
    autoUnlockRelayMs: number;
    buzzerEnabled: boolean;
    ledFeedbackEnabled: boolean;
    fallbackPinAllowed: boolean;
  }>({
    locationId: 1,
    gateLabel: 'Turnstile A1 — Main Lobby',
    hardwareModel: 'HID iCLASS SE R40 Multi-Tech',
    cardTechnology: 'DUAL_FREQ_RFID_NFC',
    connectionInterface: 'WIEGAND_26',
    portOrAddress: '192.168.10.50:4370',
    uidFormat: 'HEX_MSB',
    readRangeCm: 6,
    encryptionMode: 'AES_128_DESFIRE',
    autoUnlockRelayMs: 3000,
    buzzerEnabled: true,
    ledFeedbackEnabled: true,
    fallbackPinAllowed: true,
  });

  // Optional live webcam alignment preview for Facial Recognition calibration
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  async function loadDevices() {
    setLoading(true);
    setError(null);
    try {
      const [bioRes, cardRes] = await Promise.all([
        apiRequest<{ isDirector: boolean; sensors: BiometricSensor[] }>('/api/biometrics/sensors'),
        apiRequest<{
          isDirector: boolean;
          readers: CardReaderDevice[];
          locations: BranchOption[];
        }>('/api/access-devices/card-readers'),
      ]);
      setIsDirector(bioRes.isDirector);
      setSensors(bioRes.sensors);
      setCardReaders(cardRes.readers);
      setLocations(cardRes.locations);
      if (cardRes.locations.length > 0) {
        setNewReader((prev) => ({
          ...prev,
          locationId: cardRes.locations.some((l) => l.id === prev.locationId)
            ? prev.locationId
            : cardRes.locations[0].id,
        }));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load connected access devices.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDevices();
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  async function toggleCameraPreview() {
    if (cameraActive) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      setCameraActive(false);
      setCameraStatus(null);
      return;
    }

    setCameraStatus(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraStatus('Browser webcam API unavailable — using optical IR diagnostic telemetry.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: true });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);
    } catch {
      setCameraStatus('Camera permission denied or no webcam attached — diagnostic probe remains active.');
    }
  }

  async function handleSaveCalibration(sensor: BiometricSensor) {
    setSavingId(sensor.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ calibrated: boolean; sensor: BiometricSensor }>(
        `/api/biometrics/sensors/${sensor.id}/calibrate`,
        {
          method: 'PATCH',
          body: {
            sensitivityThreshold: sensor.sensitivity_threshold,
            livenessStrictness: sensor.liveness_strictness,
            antiSpoofEnabled: Boolean(sensor.anti_spoof_enabled),
            status: 'online',
          },
        }
      );
      setSensors((prev) => prev.map((s) => (s.id === sensor.id ? res.sensor : s)));
      setNotice(
        `Calibrated ${res.sensor.sensor_code} (${res.sensor.sensitivity_threshold}% threshold · ${res.sensor.liveness_strictness} liveness · FAR ${res.sensor.false_accept_rate}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save sensor calibration.');
    } finally {
      setSavingId(null);
    }
  }

  async function handleRunDiagnostic(sensor: BiometricSensor) {
    setTestingId(sensor.id);
    setError(null);
    try {
      const result = await apiRequest<SensorTestResult>(
        `/api/biometrics/sensors/${sensor.id}/test`,
        { method: 'POST' }
      );
      setTestResults((prev) => ({ ...prev, [sensor.id]: result }));
      setSensors((prev) =>
        prev.map((s) => (s.id === sensor.id ? { ...s, avg_match_ms: result.latencyMs } : s))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run sensor diagnostic test.');
    } finally {
      setTestingId(null);
    }
  }

  async function handleAddCardReader(e: React.FormEvent) {
    e.preventDefault();
    setAddingReader(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ created: boolean; reader: CardReaderDevice }>(
        '/api/access-devices/card-readers',
        {
          method: 'POST',
          body: newReader,
        }
      );
      setCardReaders((prev) => [...prev, res.reader]);
      setShowAddReader(false);
      setFilterType((curr) => (curr === 'fingerprint' || curr === 'facial' ? 'card_reader' : curr));
      setNotice(
        `Added Card Reader ${res.reader.reader_code} (${res.reader.hardware_model}) at ${res.reader.location_name}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add card reader.');
    } finally {
      setAddingReader(false);
    }
  }

  async function handleSaveCardReader(reader: CardReaderDevice) {
    setSavingReaderId(reader.id);
    setError(null);
    setNotice(null);
    try {
      const res = await apiRequest<{ updated: boolean; reader: CardReaderDevice }>(
        `/api/access-devices/card-readers/${reader.id}`,
        {
          method: 'PATCH',
          body: {
            gateLabel: reader.gate_label,
            hardwareModel: reader.hardware_model,
            cardTechnology: reader.card_technology,
            connectionInterface: reader.connection_interface,
            portOrAddress: reader.port_or_address,
            uidFormat: reader.uid_format,
            readRangeCm: reader.read_range_cm,
            encryptionMode: reader.encryption_mode,
            buzzerEnabled: Boolean(reader.buzzer_enabled),
            ledFeedbackEnabled: Boolean(reader.led_feedback_enabled),
            autoUnlockRelayMs: reader.auto_unlock_relay_ms,
            fallbackPinAllowed: Boolean(reader.fallback_pin_allowed),
            status: reader.status,
          },
        }
      );
      setCardReaders((prev) => prev.map((r) => (r.id === reader.id ? res.reader : r)));
      setNotice(
        `Saved Card Reader configuration for ${res.reader.reader_code} (${res.reader.card_technology} via ${res.reader.connection_interface} @ ${res.reader.port_or_address}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save card reader configuration.');
    } finally {
      setSavingReaderId(null);
    }
  }

  async function handleTestCardReader(reader: CardReaderDevice) {
    setTestingReaderId(reader.id);
    setError(null);
    try {
      const res = await apiRequest<CardReaderTestResult>(
        `/api/access-devices/card-readers/${reader.id}/test`,
        { method: 'POST' }
      );
      setReaderTestResults((prev) => ({ ...prev, [reader.id]: res }));
      if (res.passed) {
        setCardReaders((prev) =>
          prev.map((r) => (r.id === reader.id ? { ...r, avg_read_ms: res.latencyMs } : r))
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run card reader diagnostic.');
    } finally {
      setTestingReaderId(null);
    }
  }

  async function handleDeleteCardReader(reader: CardReaderDevice) {
    setDeletingReaderId(reader.id);
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/access-devices/card-readers/${reader.id}`, {
        method: 'DELETE',
      });
      setCardReaders((prev) => prev.filter((r) => r.id !== reader.id));
      setNotice(`Removed card reader ${reader.reader_code} (${reader.hardware_model}).`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to remove card reader.');
    } finally {
      setDeletingReaderId(null);
    }
  }

  if (loading) {
    return (
      <div className="py-10 text-center text-xs text-slate-500">
        Loading connected fingerprint sensors, facial IR cameras, and RFID/NFC card readers...
      </div>
    );
  }

  const filteredBiometrics =
    filterType === 'card_reader'
      ? []
      : sensors.filter((s) => filterType === 'all' || s.sensor_type === filterType);
  const filteredReaders =
    filterType === 'all' || filterType === 'card_reader' ? cardReaders : [];
  const needsCalCount =
    sensors.filter((s) => s.status === 'needs_calibration').length +
    cardReaders.filter((r) => r.status === 'needs_calibration').length;

  return (
    <div className="space-y-6">
      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {/* Header & Controls */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-semibold flex items-center gap-2">
              <Sliders className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Access Devices, Biometric Calibration & Card Reader Configuration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure connected RFID/NFC/Magstripe card readers, capacitive fingerprint pads, and
              IR 3D facial recognition gates across your gym turnstiles.
            </p>
            <div className="mt-1.5 text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
              {sensors.length + cardReaders.length} connected access devices ·{' '}
              {cardReaders.length} card reader{cardReaders.length === 1 ? '' : 's'} ·{' '}
              {sensors.filter((s) => s.sensor_type === 'fingerprint').length} fingerprint ·{' '}
              {sensors.filter((s) => s.sensor_type === 'facial').length} facial IR
              {needsCalCount > 0 ? ` · ${needsCalCount} needs attention` : ' · All calibrated'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex items-center p-0.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-xs">
              {(
                [
                  { id: 'all', label: 'All Devices' },
                  { id: 'card_reader', label: 'Card Readers' },
                  { id: 'fingerprint', label: 'Fingerprint' },
                  { id: 'facial', label: 'Facial' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterType(t.id)}
                  className={`px-2.5 py-1 rounded-md transition-colors whitespace-nowrap ${
                    filterType === t.id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white font-medium shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setShowAddReader((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
            >
              {showAddReader ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {showAddReader ? 'Close Form' : 'Add Card Reader'}
            </button>
            <button
              type="button"
              onClick={toggleCameraPreview}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {cameraActive ? (
                <>
                  <CameraOff className="w-3.5 h-3.5" /> Stop IR Preview
                </>
              ) : (
                <>
                  <Camera className="w-3.5 h-3.5" /> Test Optical Camera
                </>
              )}
            </button>
          </div>
        </div>

        {/* Add New Card Reader Inline Form */}
        {showAddReader && (
          <form
            onSubmit={handleAddCardReader}
            className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/40 dark:bg-blue-950/20 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                Register New RFID / NFC / Magstripe Card Reader
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium mb-1">Gym Branch *</label>
                <select
                  value={newReader.locationId}
                  onChange={(e) =>
                    setNewReader((p) => ({ ...p, locationId: Number(e.target.value) }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>
                      {loc.name} ({loc.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Turnstile / Gate Label *</label>
                <input
                  type="text"
                  required
                  value={newReader.gateLabel}
                  onChange={(e) => setNewReader((p) => ({ ...p, gateLabel: e.target.value }))}
                  placeholder="Turnstile A1 — Main Lobby"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Hardware Model *</label>
                <input
                  type="text"
                  required
                  value={newReader.hardwareModel}
                  onChange={(e) => setNewReader((p) => ({ ...p, hardwareModel: e.target.value }))}
                  placeholder="HID iCLASS SE R40 / ACR122U / ZKTeco KR601E"
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Card Technology</label>
                <select
                  value={newReader.cardTechnology}
                  onChange={(e) =>
                    setNewReader((p) => ({
                      ...p,
                      cardTechnology: e.target.value as CardTechnology,
                    }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {CARD_TECHNOLOGY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Connection Interface</label>
                <select
                  value={newReader.connectionInterface}
                  onChange={(e) =>
                    setNewReader((p) => ({
                      ...p,
                      connectionInterface: e.target.value as CardConnectionInterface,
                    }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {CONNECTION_INTERFACE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Port / IP Address *</label>
                <input
                  type="text"
                  required
                  value={newReader.portOrAddress}
                  onChange={(e) => setNewReader((p) => ({ ...p, portOrAddress: e.target.value }))}
                  placeholder="192.168.10.50:4370 or USB-HID-01"
                  className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Card UID Format</label>
                <select
                  value={newReader.uidFormat}
                  onChange={(e) =>
                    setNewReader((p) => ({ ...p, uidFormat: e.target.value as CardUidFormat }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {UID_FORMAT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-medium mb-1">Encryption Mode</label>
                <select
                  value={newReader.encryptionMode}
                  onChange={(e) =>
                    setNewReader((p) => ({
                      ...p,
                      encryptionMode: e.target.value as CardEncryptionMode,
                    }))
                  }
                  className="w-full px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {ENCRYPTION_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-medium mb-1">Range (cm)</label>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={newReader.readRangeCm}
                    onChange={(e) =>
                      setNewReader((p) => ({ ...p, readRangeCm: Number(e.target.value) || 6 }))
                    }
                    className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Relay (ms)</label>
                  <input
                    type="number"
                    min={500}
                    max={15000}
                    step={250}
                    value={newReader.autoUnlockRelayMs}
                    onChange={(e) =>
                      setNewReader((p) => ({
                        ...p,
                        autoUnlockRelayMs: Number(e.target.value) || 3000,
                      }))
                    }
                    className="w-full px-2.5 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-blue-200/70 dark:border-blue-900/50">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newReader.buzzerEnabled}
                    onChange={(e) =>
                      setNewReader((p) => ({ ...p, buzzerEnabled: e.target.checked }))
                    }
                    className="rounded accent-blue-700"
                  />
                  <span>Buzzer Beep</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newReader.ledFeedbackEnabled}
                    onChange={(e) =>
                      setNewReader((p) => ({ ...p, ledFeedbackEnabled: e.target.checked }))
                    }
                    className="rounded accent-blue-700"
                  />
                  <span>Green/Red LED</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newReader.fallbackPinAllowed}
                    onChange={(e) =>
                      setNewReader((p) => ({ ...p, fallbackPinAllowed: e.target.checked }))
                    }
                    className="rounded accent-blue-700"
                  />
                  <span>Allow Fallback Code / PIN</span>
                </label>
              </div>
              <button
                type="submit"
                disabled={addingReader}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingReader ? 'Registering Reader...' : 'Save & Activate Card Reader'}
              </button>
            </div>
          </form>
        )}

        {cameraStatus && (
          <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            {cameraStatus}
          </div>
        )}

        {cameraActive && (
          <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row items-center gap-5">
            <div className="relative w-full sm:w-64 aspect-video rounded-lg overflow-hidden bg-slate-900 border border-slate-700 shrink-0">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              <div className="pointer-events-none absolute inset-4 border border-blue-400/70 rounded-lg" />
            </div>
            <div className="text-xs text-slate-300 space-y-1.5">
              <div className="font-semibold text-white">Live Facial Alignment Frame Active</div>
              <p className="text-slate-400 leading-relaxed">
                Center the subject inside the reticle to inspect ambient exposure and focal
                alignment before committing IR facial threshold calibration across lobby turnstiles.
              </p>
              <div className="font-mono text-[11px] text-emerald-400">
                Stream active · Anti-spoof depth grid ready
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Card Readers Configuration Grid */}
      {filteredReaders.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
              <CreditCard className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              RFID / NFC / Magstripe Card Readers ({filteredReaders.length})
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Director Admin & Branch Managers can configure reader protocol, port, encryption & relay timing
            </span>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredReaders.map((reader) => {
              const testRes = readerTestResults[reader.id];
              return (
                <section
                  key={reader.id}
                  className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-4">
                    {/* Reader Identity Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-400 shrink-0">
                          <CreditCard className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <div className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                            {reader.hardware_model}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">{reader.reader_code}</span> ·{' '}
                            {reader.location_name} · {reader.gate_label}
                          </div>
                        </div>
                      </div>
                      <select
                        aria-label={`Status for ${reader.reader_code}`}
                        value={reader.status}
                        onChange={(e) =>
                          setCardReaders((prev) =>
                            prev.map((r) =>
                              r.id === reader.id
                                ? {
                                    ...r,
                                    status: e.target.value as CardReaderDevice['status'],
                                  }
                                : r
                            )
                          )
                        }
                        className={`px-2 py-1 text-xs font-semibold rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shrink-0 ${
                          reader.status === 'online'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : reader.status === 'needs_calibration'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        <option value="online">Online</option>
                        <option value="needs_calibration">Needs Calibration</option>
                        <option value="offline">Offline</option>
                      </select>
                    </div>

                    {/* Telemetry Strip */}
                    <div className="grid grid-cols-3 gap-3 py-2.5 border-y border-slate-100 dark:border-slate-800 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500">Avg Read</div>
                        <div className="font-mono font-semibold tabular-nums mt-0.5">
                          {reader.avg_read_ms} ms
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Read Range</div>
                        <div className="font-mono font-semibold tabular-nums mt-0.5">
                          {reader.read_range_cm} cm
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Relay Hold</div>
                        <div className="font-mono font-semibold tabular-nums mt-0.5">
                          {(reader.auto_unlock_relay_ms / 1000).toFixed(1)} s
                        </div>
                      </div>
                    </div>

                    {/* Configuration Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block font-medium mb-1">Card Technology</label>
                        <select
                          value={reader.card_technology}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? {
                                      ...r,
                                      card_technology: e.target.value as CardTechnology,
                                    }
                                  : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {CARD_TECHNOLOGY_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Connection Interface</label>
                        <select
                          value={reader.connection_interface}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? {
                                      ...r,
                                      connection_interface: e.target
                                        .value as CardConnectionInterface,
                                    }
                                  : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {CONNECTION_INTERFACE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Port / IP Address</label>
                        <input
                          type="text"
                          value={reader.port_or_address}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id ? { ...r, port_or_address: e.target.value } : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Gate / Turnstile</label>
                        <input
                          type="text"
                          value={reader.gate_label}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id ? { ...r, gate_label: e.target.value } : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>

                      <div>
                        <label className="block font-medium mb-1">UID Output Format</label>
                        <select
                          value={reader.uid_format}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, uid_format: e.target.value as CardUidFormat }
                                  : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {UID_FORMAT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">Card Encryption</label>
                        <select
                          value={reader.encryption_mode}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? {
                                      ...r,
                                      encryption_mode: e.target.value as CardEncryptionMode,
                                    }
                                  : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        >
                          {ENCRYPTION_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block font-medium mb-1">
                          RF Read Range ({reader.read_range_cm} cm)
                        </label>
                        <input
                          type="range"
                          min={1}
                          max={20}
                          value={reader.read_range_cm}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, read_range_cm: Number(e.target.value) }
                                  : r
                              )
                            )
                          }
                          className="w-full accent-indigo-700"
                        />
                      </div>

                      <div>
                        <label className="block font-medium mb-1">
                          Solenoid Relay Hold (ms)
                        </label>
                        <input
                          type="number"
                          min={500}
                          max={15000}
                          step={250}
                          value={reader.auto_unlock_relay_ms}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, auto_unlock_relay_ms: Number(e.target.value) || 3000 }
                                  : r
                              )
                            )
                          }
                          className="w-full px-2.5 py-1.5 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(reader.buzzer_enabled)}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, buzzer_enabled: e.target.checked ? 1 : 0 }
                                  : r
                              )
                            )
                          }
                          className="rounded accent-indigo-700"
                        />
                        <span>Buzzer Beep</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(reader.led_feedback_enabled)}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, led_feedback_enabled: e.target.checked ? 1 : 0 }
                                  : r
                              )
                            )
                          }
                          className="rounded accent-indigo-700"
                        />
                        <span>LED Indicator</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={Boolean(reader.fallback_pin_allowed)}
                          onChange={(e) =>
                            setCardReaders((prev) =>
                              prev.map((r) =>
                                r.id === reader.id
                                  ? { ...r, fallback_pin_allowed: e.target.checked ? 1 : 0 }
                                  : r
                              )
                            )
                          }
                          className="rounded accent-indigo-700"
                        />
                        <span>Allow Code / PIN Fallback</span>
                      </label>
                    </div>

                    {testRes && (
                      <div
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          testRes.passed
                            ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                            : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono font-semibold tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            {testRes.passed ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            {testRes.passed ? 'READER HANDSHAKE OK' : 'CHECK HARDWARE'}
                          </span>
                          <span>
                            {testRes.latencyMs} ms · {testRes.cardsIndexed} branch cards
                          </span>
                        </div>
                        <div className="text-[11px] opacity-90">{testRes.rfSignalStrength}</div>
                        <div className="text-[11px] font-mono opacity-80">
                          {testRes.interfaceHandshake}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={testingReaderId === reader.id}
                        onClick={() => handleTestCardReader(reader)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        {testingReaderId === reader.id ? 'Testing...' : 'Test Reader'}
                      </button>
                      {isDirector && (
                        <button
                          type="button"
                          disabled={deletingReaderId === reader.id}
                          onClick={() => handleDeleteCardReader(reader)}
                          className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                          title="Remove card reader"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={savingReaderId === reader.id}
                      onClick={() => handleSaveCardReader(reader)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {savingReaderId === reader.id ? 'Saving...' : 'Save Reader Config'}
                    </button>
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* Connected Biometric Sensors Grid */}
      {filteredBiometrics.length > 0 && (
        <div className="space-y-3">
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <Fingerprint className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            Biometric Turnstile Sensors ({filteredBiometrics.length})
          </h3>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredBiometrics.map((sensor) => {
              const result = testResults[sensor.id];
              const isFp = sensor.sensor_type === 'fingerprint';
              return (
                <section
                  key={sensor.id}
                  className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-4">
                    {/* Sensor Identity Row */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="p-2 rounded-lg bg-slate-100 dark:bg-slate-900 text-blue-700 dark:text-blue-400 shrink-0">
                          {isFp ? (
                            <Fingerprint className="w-4 h-4" />
                          ) : (
                            <ScanFace className="w-4 h-4" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                              {sensor.hardware_model}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                            <span className="font-mono">{sensor.sensor_code}</span> ·{' '}
                            {sensor.location_name} · {sensor.gate_label}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold capitalize whitespace-nowrap shrink-0 ${
                          sensor.status === 'online'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : sensor.status === 'needs_calibration'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {sensor.status.replace('_', ' ')}
                      </span>
                    </div>

                    {/* Telemetry Summary Strip */}
                    <div className="grid grid-cols-3 gap-3 py-2.5 border-y border-slate-100 dark:border-slate-800 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-500">Avg Match</div>
                        <div className="font-mono font-semibold tabular-nums mt-0.5">
                          {sensor.avg_match_ms} ms
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">False Accept Rate</div>
                        <div className="font-mono font-semibold tabular-nums mt-0.5">
                          {sensor.false_accept_rate}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-500">Last Calibrated</div>
                        <div className="font-mono tabular-nums text-[11px] mt-0.5 truncate">
                          {new Date(sensor.last_calibrated_at).toLocaleDateString()}
                        </div>
                      </div>
                    </div>

                    {/* Calibration Controls */}
                    <div className="space-y-3 text-xs">
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label htmlFor={`threshold-${sensor.id}`} className="font-medium">
                            {isFp
                              ? 'Ridge Match Sensitivity Threshold'
                              : 'Facial Cosine Match Threshold'}
                          </label>
                          <span className="font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
                            {sensor.sensitivity_threshold}%
                          </span>
                        </div>
                        <input
                          id={`threshold-${sensor.id}`}
                          type="range"
                          min={60}
                          max={99}
                          disabled={!isDirector}
                          value={sensor.sensitivity_threshold}
                          onChange={(e) =>
                            setSensors((prev) =>
                              prev.map((s) =>
                                s.id === sensor.id
                                  ? { ...s, sensitivity_threshold: Number(e.target.value) }
                                  : s
                              )
                            )
                          }
                          className="w-full accent-blue-700 disabled:opacity-60"
                        />
                        <div className="flex justify-between text-[10px] font-mono text-slate-400">
                          <span>60% (Faster)</span>
                          <span>88% (Balanced)</span>
                          <span>99% (Maximum Security)</span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                        <div>
                          <label htmlFor={`liveness-${sensor.id}`} className="block font-medium mb-1">
                            Liveness Strictness
                          </label>
                          <select
                            id={`liveness-${sensor.id}`}
                            disabled={!isDirector}
                            value={sensor.liveness_strictness}
                            onChange={(e) =>
                              setSensors((prev) =>
                                prev.map((s) =>
                                  s.id === sensor.id
                                    ? {
                                        ...s,
                                        liveness_strictness: e.target
                                          .value as BiometricSensor['liveness_strictness'],
                                      }
                                    : s
                                )
                              )
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 disabled:opacity-60"
                          >
                            <option value="standard">Standard</option>
                            <option value="high">High</option>
                            <option value="maximum">Maximum</option>
                          </select>
                        </div>
                        <div className="flex items-end pb-1.5">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              disabled={!isDirector}
                              checked={Boolean(sensor.anti_spoof_enabled)}
                              onChange={(e) =>
                                setSensors((prev) =>
                                  prev.map((s) =>
                                    s.id === sensor.id
                                      ? { ...s, anti_spoof_enabled: e.target.checked ? 1 : 0 }
                                      : s
                                  )
                                )
                              }
                              className="rounded border-slate-300 dark:border-slate-700 accent-blue-700"
                            />
                            <span className="font-medium">Anti-Spoof / PAD Active</span>
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Live Diagnostic Result */}
                    {result && (
                      <div
                        className={`p-3 rounded-lg border text-xs space-y-1 ${
                          result.passed
                            ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
                            : 'border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200'
                        }`}
                      >
                        <div className="flex items-center justify-between font-mono font-semibold tabular-nums">
                          <span className="inline-flex items-center gap-1.5">
                            {result.passed ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5" />
                            )}
                            {result.passed ? 'DIAGNOSTIC PASSED' : 'RECALIBRATION ADVISED'}
                          </span>
                          <span>
                            {result.confidenceScore}% vs {result.thresholdUsed}% ·{' '}
                            {result.latencyMs} ms
                          </span>
                        </div>
                        <div className="text-[11px] opacity-90">{result.signalQuality}</div>
                        <div className="text-[11px] font-mono opacity-80">
                          {result.livenessResult}
                          {result.enrolledTemplatesChecked !== undefined
                            ? ` · ${result.enrolledTemplatesChecked} site templates indexed`
                            : ''}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Action Row */}
                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      disabled={testingId === sensor.id}
                      onClick={() => handleRunDiagnostic(sensor)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      {testingId === sensor.id ? 'Testing Sensor...' : 'Run Sensor Test'}
                    </button>
                    {isDirector && (
                      <button
                        type="button"
                        disabled={savingId === sensor.id}
                        onClick={() => handleSaveCalibration(sensor)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 whitespace-nowrap"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {savingId === sensor.id ? 'Calibrating...' : 'Save Calibration'}
                      </button>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
