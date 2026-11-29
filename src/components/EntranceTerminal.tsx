import React, { useEffect, useMemo, useRef, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Fingerprint,
  ScanFace,
  QrCode,
  Hash,
  KeyRound,
  CreditCard,
  UserCheck,
  ShieldAlert,
  Camera,
  CameraOff,
  ArrowLeft,
  Delete,
  CheckCircle2,
  XCircle,
  Search,
  Wifi,
  Info,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { AuthShieldMark, PoweredByKaylixFooter } from './BrandIdentity';
import type { CardReaderDevice } from '../types';

interface KioskMember {
  id: number;
  member_code: string;
  full_name: string;
  status: 'active' | 'expiring_soon' | 'overdue' | 'suspended';
  subscription_end: string;
  serial_code: string;
  pin_hint: string;
  fingerprint_template_id: string;
  face_vector_id: string;
  qr_secret_token: string;
  rfid_card_uid?: string;
  biometrics_enrolled?: number;
  payment_status?: 'pending_confirmation' | 'confirmed' | 'flagged' | null;
  plan_name: string;
  location_id: number;
  location_name: string;
}

interface KioskLocation {
  id: number;
  code: string;
  name: string;
  city: string;
  active_gates: number;
}

interface VerifyResponse {
  decision: 'GRANTED' | 'DENIED';
  denyReason: string | null;
  latencyMs: number;
  logId: number;
  entryHash: string;
  authMethod: string;
  gateLabel: string;
  timestamp: string;
  alertTriggered: { id: number; severity: string; title: string } | null;
  member: {
    memberCode: string;
    fullName: string;
    planName: string;
    accessZones: string;
    status: string;
    subscriptionEnd: string;
    daysRemaining: number | null;
  } | null;
}

type EntryMethod =
  | 'fingerprint'
  | 'facial_recognition'
  | 'rfid_card'
  | 'qr_mobile'
  | 'qr_entrance'
  | 'member_code'
  | 'serial_code'
  | 'pin_code';

const CARD_TECH_LABELS: Record<string, string> = {
  RFID_125KHZ: '125 kHz RFID (EM/HID)',
  MIFARE_13_56MHZ: '13.56 MHz MIFARE Classic/DESFire',
  NFC_ISO14443A: 'NFC ISO-14443A Contactless',
  MAGSTRIPE_ISO7811: 'Magnetic Stripe ISO-7811',
  DUAL_FREQ_RFID_NFC: 'Dual-Frequency RFID + NFC',
};

const INTERFACE_LABELS: Record<string, string> = {
  USB_HID: 'USB HID Keyboard Wedge',
  WIEGAND_26: 'Wiegand-26',
  WIEGAND_34: 'Wiegand-34',
  RS485_OSDP: 'RS-485 OSDP v2',
  TCP_IP_ETHERNET: 'TCP/IP Ethernet',
  SERIAL_COM: 'Serial RS-232 COM',
};

interface EntranceTerminalProps {
  standalone?: boolean;
  onBack?: () => void;
  onVerificationComplete?: () => void;
}

export const EntranceTerminal: React.FC<EntranceTerminalProps> = ({
  standalone = false,
  onBack,
  onVerificationComplete,
}) => {
  const [members, setMembers] = useState<KioskMember[]>([]);
  const [locations, setLocations] = useState<KioskLocation[]>([]);
  const [cardReaders, setCardReaders] = useState<CardReaderDevice[]>([]);
  const [selectedLocId, setSelectedLocId] = useState<number>(1);
  const [selectedReaderId, setSelectedReaderId] = useState<number | null>(null);
  const [gateLabel, setGateLabel] = useState('Turnstile A1 — Main Lobby');
  const [method, setMethod] = useState<EntryMethod>('fingerprint');
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [credentialInput, setCredentialInput] = useState('');
  const [pinValue, setPinValue] = useState('');
  const [pinMemberCodeHint, setPinMemberCodeHint] = useState('');
  const [rosterSearch, setRosterSearch] = useState('');
  const [scanning, setScanning] = useState(false);
  const [result, setResult] = useState<VerifyResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Camera state for Facial Recognition
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const [faceImgFailed, setFaceImgFailed] = useState(false);

  useEffect(() => {
    apiRequest<{
      members: KioskMember[];
      locations: KioskLocation[];
      cardReaders?: CardReaderDevice[];
    }>('/api/kiosk/directory', {
      skipAuth: true,
    })
      .then((res) => {
        setMembers(res.members);
        setLocations(res.locations);
        setCardReaders(res.cardReaders ?? []);
        if (res.locations.length > 0) setSelectedLocId(res.locations[0].id);
        if (res.members.length > 0) {
          setSelectedMemberId(res.members[0].id);
          setCredentialInput(res.members[0].fingerprint_template_id);
        }
      })
      .catch(() => setError('Unable to load terminal directory.'));

    return () => {
      stopCamera();
    };
  }, []);

  const branchReaders = useMemo(
    () => cardReaders.filter((r) => r.location_id === selectedLocId),
    [cardReaders, selectedLocId]
  );

  useEffect(() => {
    if (branchReaders.length > 0) {
      if (!selectedReaderId || !branchReaders.some((r) => r.id === selectedReaderId)) {
        setSelectedReaderId(branchReaders[0].id);
      }
    } else {
      setSelectedReaderId(null);
    }
  }, [branchReaders, selectedReaderId]);

  const activeReader = branchReaders.find((r) => r.id === selectedReaderId) ?? branchReaders[0] ?? null;
  const activeMember = members.find((m) => m.id === selectedMemberId) ?? null;

  useEffect(() => {
    if (!activeMember) return;
    if (method === 'fingerprint') setCredentialInput(activeMember.fingerprint_template_id);
    else if (method === 'facial_recognition') setCredentialInput(activeMember.face_vector_id);
    else if (method === 'rfid_card') setCredentialInput(activeMember.rfid_card_uid || '');
    else if (method === 'qr_mobile' || method === 'qr_entrance')
      setCredentialInput(activeMember.qr_secret_token);
    else if (method === 'member_code') setCredentialInput(activeMember.member_code);
    else if (method === 'serial_code') setCredentialInput(activeMember.serial_code);
    else if (method === 'pin_code') {
      setPinValue(activeMember.pin_hint);
      setPinMemberCodeHint('');
    }
  }, [method, selectedMemberId]);

  async function startCamera() {
    setCameraNotice(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: 480, height: 360 },
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      });
    } catch {
      setCameraNotice(
        'Live webcam unavailable in this environment — using enrolled facial vector biometric feed.'
      );
      setCameraActive(false);
    }
  }

  function stopCamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function runVerification(overrideCred?: string) {
    setError(null);
    const cred =
      overrideCred ?? (method === 'pin_code' ? pinValue.trim() : credentialInput.trim());
    if (!cred) {
      setError('Enter or select a credential to verify turnstile access.');
      return;
    }

    setScanning(true);
    try {
      await new Promise((r) => setTimeout(r, 240));
      const res = await apiRequest<VerifyResponse>('/api/access/verify', {
        method: 'POST',
        skipAuth: true,
        body: {
          authMethod: method,
          credential: cred,
          locationId: selectedLocId,
          gateLabel,
          memberCode: method === 'pin_code' && pinMemberCodeHint.trim() ? pinMemberCodeHint.trim() : undefined,
          readerId: method === 'rfid_card' && activeReader ? activeReader.id : undefined,
        },
      });
      setResult(res);
      onVerificationComplete?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setScanning(false);
    }
  }

  const methods: Array<{ id: EntryMethod; label: string; icon: React.ReactNode }> = [
    { id: 'fingerprint', label: 'Fingerprint', icon: <Fingerprint className="w-4 h-4" /> },
    { id: 'facial_recognition', label: 'Facial Scan', icon: <ScanFace className="w-4 h-4" /> },
    { id: 'rfid_card', label: 'Card Reader', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'qr_mobile', label: 'Mobile QR', icon: <QrCode className="w-4 h-4" /> },
    { id: 'qr_entrance', label: 'Entrance QR', icon: <QrCode className="w-4 h-4" /> },
    { id: 'member_code', label: 'Member Code', icon: <UserCheck className="w-4 h-4" /> },
    { id: 'serial_code', label: 'Serial Key', icon: <Hash className="w-4 h-4" /> },
    { id: 'pin_code', label: 'PIN Keypad', icon: <KeyRound className="w-4 h-4" /> },
  ];

  const statusTone = (status: string) => {
    if (status === 'active') return 'text-emerald-700 dark:text-emerald-400';
    if (status === 'expiring_soon') return 'text-amber-700 dark:text-amber-400';
    return 'text-red-700 dark:text-red-400';
  };

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.member_code.toLowerCase().includes(q) ||
        m.serial_code.toLowerCase().includes(q) ||
        (m.rfid_card_uid ?? '').toLowerCase().includes(q) ||
        m.pin_hint.includes(q)
    );
  }, [members, rosterSearch]);

  const entrancePosterPayload = `AUTHS-GATE|LOC-${selectedLocId}|${gateLabel.replace(/\s+/g, '_')}`;

  return (
    <div className={standalone ? 'min-h-screen bg-slate-50 dark:bg-[#090D16] p-6 lg:p-10' : ''}>
      <div className={standalone ? 'max-w-[1320px] mx-auto space-y-6' : 'space-y-6'}>
        {standalone && (
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <AuthShieldMark size="md" />
              <div>
                <h1 className="font-display text-lg font-extrabold tracking-tight">
                  <span className="text-[#F97316]">KaylixSoft</span>{' '}
                  <span className="text-[#1D4ED8] dark:text-[#60A5FA]">Auth</span>
                  <span className="text-black dark:text-slate-100">Shield</span>{' '}
                  <span className="font-semibold text-slate-700 dark:text-slate-200">
                    Entrance Terminal
                  </span>
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Gymnastic Pro 3.3.1 · Real-time biometric, RFID/NFC card, QR, member code, serial
                  key, and 6-digit PIN validation
                </p>
              </div>
            </div>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to Login
              </button>
            )}
          </div>
        )}

        {/* Gate & Location Selector Row */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-lg font-semibold">
              Multi-Modal Turnstile Verification
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Every scan validates live payment confirmation & subscription standing and writes an
              AES-256-GCM chained audit entry.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              aria-label="Gym Location"
              value={selectedLocId}
              onChange={(e) => setSelectedLocId(Number(e.target.value))}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              {locations.map((loc) => (
                <option key={loc.id} value={loc.id}>
                  {loc.name} ({loc.code})
                </option>
              ))}
            </select>
            <select
              aria-label="Turnstile Gate"
              value={gateLabel}
              onChange={(e) => setGateLabel(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
            >
              <option value="Turnstile A1 — Main Lobby">Turnstile A1 — Main Lobby</option>
              <option value="Turnstile A2 — Priority Lane">Turnstile A2 — Priority Lane</option>
              <option value="Turnstile B1 — Fulton Entry">Turnstile B1 — Fulton Entry</option>
              <option value="Gate C1 — Terminal Concourse">Gate C1 — Terminal Concourse</option>
            </select>
          </div>
        </div>

        {/* Fallback Access Policy Info Bar */}
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/20 text-xs text-slate-700 dark:text-slate-300">
          <Info className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
          <div>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              No Fingerprint, Facial Scan, or Mobile QR?
            </span>{' '}
            Once payment is confirmed in the Accounts Portal,{' '}
            <strong className="text-slate-900 dark:text-white">any single one</strong> of{' '}
            <button
              type="button"
              onClick={() => {
                setMethod('member_code');
                setResult(null);
              }}
              className="underline font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800"
            >
              Member Code
            </button>{' '}
            (e.g. <span className="font-mono">MEM-2684</span>),{' '}
            <button
              type="button"
              onClick={() => {
                setMethod('serial_code');
                setResult(null);
              }}
              className="underline font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800"
            >
              Access Serial Key
            </button>{' '}
            (e.g. <span className="font-mono">KXS-2026-2684-BAS</span>),{' '}
            <button
              type="button"
              onClick={() => {
                setMethod('pin_code');
                setResult(null);
              }}
              className="underline font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800"
            >
              6-Digit Entry PIN
            </button>
            , or{' '}
            <button
              type="button"
              onClick={() => {
                setMethod('rfid_card');
                setResult(null);
              }}
              className="underline font-semibold text-blue-700 dark:text-blue-400 hover:text-blue-800"
            >
              RFID/NFC Access Card
            </button>{' '}
            independently unlocks the turnstile.
          </div>
        </div>

        {/* Method Tabs */}
        <div
          role="tablist"
          aria-label="Entrance authentication methods"
          className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg"
        >
          {methods.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={method === m.id}
              onClick={() => {
                setMethod(m.id);
                setResult(null);
                setError(null);
                if (m.id !== 'facial_recognition') stopCamera();
              }}
              className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                method === m.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {m.icon}
              {m.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Hardware Sensor / Input Console */}
          <div className="lg:col-span-7 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            {error && (
              <div className="p-3 text-xs rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            {/* 1. FINGERPRINT SENSOR */}
            {method === 'fingerprint' && (
              <div className="space-y-5">
                <div className="flex flex-col sm:flex-row items-center gap-6 py-4">
                  <button
                    type="button"
                    onClick={() => runVerification()}
                    disabled={scanning}
                    className="relative w-36 h-36 rounded-2xl border border-slate-300 dark:border-slate-700 bg-slate-950 flex flex-col items-center justify-center gap-2 overflow-hidden hover:border-blue-500 transition-colors shrink-0 group"
                  >
                    <Fingerprint
                      className={`w-14 h-14 transition-colors ${
                        scanning
                          ? 'text-blue-400'
                          : 'text-slate-300 group-hover:text-blue-400'
                      }`}
                    />
                    <span className="text-[11px] font-mono text-slate-400">
                      {scanning ? 'MATCHING...' : 'PRESS SENSOR'}
                    </span>
                    {scanning && (
                      <div className="absolute inset-x-3 top-2 h-0.5 bg-blue-400 animate-scan-beam" />
                    )}
                  </button>

                  <div className="space-y-2 flex-1">
                    <h3 className="font-display text-base font-semibold">
                      Capacitive Fingerprint Turnstile Sensor
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Captures 500 DPI minutiae hash and validates subscription standing in real
                      time. If biometrics are unavailable, switch to Card Reader, Member Code,
                      Serial Key, or PIN Keypad above.
                    </p>
                    <div className="pt-2">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Sensor Template ID
                      </label>
                      <input
                        type="text"
                        value={credentialInput}
                        onChange={(e) => setCredentialInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runVerification();
                        }}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                >
                  {scanning ? 'Validating Fingerprint...' : 'Verify Fingerprint Access'}
                </button>
              </div>
            )}

            {/* 2. FACIAL RECOGNITION */}
            {method === 'facial_recognition' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-display text-base font-semibold">
                      Optical Facial Recognition Gate
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Liveness verification paired with 128-D enrolled facial signature lookup.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={cameraActive ? stopCamera : startCamera}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    {cameraActive ? (
                      <>
                        <CameraOff className="w-3.5 h-3.5" /> Stop Camera
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" /> Enable Webcam
                      </>
                    )}
                  </button>
                </div>

                <div className="relative h-56 rounded-lg overflow-hidden border border-slate-300 dark:border-slate-700 bg-slate-950 flex items-center justify-center">
                  {cameraActive ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover grayscale"
                    />
                  ) : !faceImgFailed ? (
                    <img
                      src="/src/assets/images/member_bw_face_scan_1795793605425.jpg"
                      alt="Monochrome biometric facial enrollment capture preview"
                      referrerPolicy="no-referrer"
                      onError={() => setFaceImgFailed(true)}
                      className="w-full h-full object-cover grayscale opacity-90"
                    />
                  ) : (
                    <ScanFace className="w-16 h-16 text-slate-500" />
                  )}

                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="w-36 h-40 border border-blue-400/80 rounded-xl relative overflow-hidden">
                      {scanning && (
                        <div className="absolute inset-x-0 top-0 h-0.5 bg-blue-400 animate-scan-beam" />
                      )}
                    </div>
                  </div>
                </div>

                {cameraNotice && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">{cameraNotice}</p>
                )}

                <div className="flex gap-3">
                  <input
                    type="text"
                    value={credentialInput}
                    onChange={(e) => setCredentialInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') runVerification();
                    }}
                    placeholder="FACE-V4-8821-CLARA"
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => runVerification()}
                    disabled={scanning}
                    className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors whitespace-nowrap"
                  >
                    {scanning ? 'Scanning Face...' : 'Verify Face Match'}
                  </button>
                </div>
              </div>
            )}

            {/* 3. RFID / NFC / MAGSTRIPE CARD READER */}
            {method === 'rfid_card' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold">
                      RFID / NFC / Magstripe Access Card Reader
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Tap a contactless gym card or swipe via a USB HID / Wiegand / Ethernet card
                      reader. Configure devices in Staff & Settings → Access Devices & Card Readers.
                    </p>
                  </div>
                </div>

                {/* Connected Hardware Reader Selector */}
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label htmlFor="terminal-card-reader" className="font-medium text-slate-700 dark:text-slate-300">
                      Active Branch Card Reader Hardware
                    </label>
                    {activeReader && (
                      <span
                        className={`font-mono text-[11px] font-semibold uppercase ${
                          activeReader.status === 'online'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : activeReader.status === 'needs_calibration'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        ● {activeReader.status.replace('_', ' ')}
                      </span>
                    )}
                  </div>
                  {branchReaders.length > 0 ? (
                    <>
                      <select
                        id="terminal-card-reader"
                        value={activeReader?.id ?? ''}
                        onChange={(e) => setSelectedReaderId(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      >
                        {branchReaders.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.reader_code} — {r.hardware_model} ({r.gate_label})
                          </option>
                        ))}
                      </select>
                      {activeReader && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 pt-1">
                          <span>{CARD_TECH_LABELS[activeReader.card_technology] ?? activeReader.card_technology}</span>
                          <span>{INTERFACE_LABELS[activeReader.connection_interface] ?? activeReader.connection_interface}</span>
                          <span>Port: {activeReader.port_or_address}</span>
                          <span>Relay: {activeReader.auto_unlock_relay_ms} ms</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400">
                      No card reader configured for this branch yet — add one in Staff & Settings →
                      Access Devices & Card Readers, or tap a USB HID keyboard-wedge card below.
                    </div>
                  )}
                </div>

                {/* Interactive Contactless Card Tap Zone + UID Input */}
                <div className="flex flex-col sm:flex-row items-center gap-5 py-2">
                  <button
                    type="button"
                    onClick={() => runVerification()}
                    disabled={scanning || activeReader?.status === 'offline'}
                    className="relative w-40 h-28 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 flex flex-col items-center justify-center gap-1.5 overflow-hidden hover:border-blue-500 transition-colors shrink-0 group disabled:opacity-50"
                  >
                    <div className="flex items-center gap-1.5 text-slate-300 group-hover:text-blue-400 transition-colors">
                      <CreditCard className="w-8 h-8" />
                      <Wifi className="w-5 h-5 rotate-90" />
                    </div>
                    <span className="text-[11px] font-mono text-slate-400">
                      {scanning ? 'READING CARD...' : 'TAP / SWIPE CARD'}
                    </span>
                    {scanning && (
                      <div className="absolute inset-x-3 top-2 h-0.5 bg-blue-400 animate-scan-beam" />
                    )}
                  </button>

                  <div className="space-y-2 flex-1 w-full">
                    <label htmlFor="rfid-uid-input" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Card UID / Badge Serial (USB HID readers auto-fill & press Enter)
                    </label>
                    <input
                      id="rfid-uid-input"
                      type="text"
                      value={credentialInput}
                      onChange={(e) => setCredentialInput(e.target.value.toUpperCase())}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') runVerification();
                      }}
                      placeholder="RFID-2026-1041-2F9A"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tracking-wider rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning || activeReader?.status === 'offline'}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                >
                  {scanning ? 'Validating Access Card...' : 'Verify Card Reader Tap'}
                </button>
              </div>
            )}

            {/* 4. MOBILE APP QR PASS */}
            {method === 'qr_mobile' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <div className="p-4 bg-white rounded-xl border border-slate-200 shrink-0">
                    <QRCodeSVG value={credentialInput || 'AUTHS|EMPTY'} size={136} />
                  </div>
                  <div className="space-y-2 flex-1">
                    <h3 className="font-display text-base font-semibold">
                      Member Mobile App QR Scanner
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Members present the unique HMAC-signed QR code from their AuthShield mobile
                      app to the optical gate reader.
                    </p>
                    <div className="pt-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Scanned QR Payload
                      </label>
                      <input
                        type="text"
                        value={credentialInput}
                        onChange={(e) => setCredentialInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runVerification();
                        }}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                >
                  {scanning ? 'Validating Mobile QR...' : 'Scan Mobile QR Pass'}
                </button>
              </div>
            )}

            {/* 5. ENTRANCE POSTED QR */}
            {method === 'qr_entrance' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <div className="p-4 bg-white rounded-xl border border-slate-200 shrink-0 text-center">
                    <QRCodeSVG value={entrancePosterPayload} size={136} />
                    <div className="text-[10px] font-mono text-slate-600 mt-2">
                      WALL QR · LOC-{selectedLocId}
                    </div>
                  </div>
                  <div className="space-y-2 flex-1">
                    <h3 className="font-display text-base font-semibold">
                      Entrance Wall QR Phone Check-In
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Customer scans the static QR placard mounted at the entrance using their
                      iOS/Android AuthShield app, which signs and transmits their membership token
                      to unlock the gate.
                    </p>
                    <div className="pt-1">
                      <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                        Mobile App Check-In Token
                      </label>
                      <input
                        type="text"
                        value={credentialInput}
                        onChange={(e) => setCredentialInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') runVerification();
                        }}
                        className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                >
                  {scanning ? 'Confirming Phone Check-In...' : 'Simulate Phone Scan of Entrance QR'}
                </button>
              </div>
            )}

            {/* 6. MEMBER CODE ENTRY (FALLBACK #1) */}
            {method === 'member_code' && (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">
                    Member Code Direct Entry
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter the member’s ID code (e.g. <span className="font-mono">MEM-2684</span>)
                    when fingerprint, facial scan, or mobile QR is unavailable. Works independently
                    once payment is confirmed in Accounts Portal.
                  </p>
                </div>
                <input
                  type="text"
                  value={credentialInput}
                  onChange={(e) => setCredentialInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') runVerification();
                  }}
                  placeholder="MEM-2684"
                  className="w-full px-4 py-3 text-base font-mono tracking-wider rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                >
                  {scanning ? 'Validating Member Code...' : 'Unlock Gate with Member Code'}
                </button>
              </div>
            )}

            {/* 7. ACCESS SERIAL KEY ENTRY (FALLBACK #2) */}
            {method === 'serial_code' && (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">
                    Access Serial Key Entry
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter the unique alphanumeric Access Serial Key (e.g.{' '}
                    <span className="font-mono">KXS-2026-2684-BAS</span>) issued on the receipt or
                    WhatsApp/Email confirmation. Also accepts a Member Code.
                  </p>
                </div>
                <input
                  type="text"
                  value={credentialInput}
                  onChange={(e) => setCredentialInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') runVerification();
                  }}
                  placeholder="KXS-2026-2684-BAS"
                  className="w-full px-4 py-3 text-base font-mono tracking-wider rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={() => runVerification()}
                  disabled={scanning}
                  className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors"
                >
                  {scanning ? 'Validating Access Serial Key...' : 'Unlock Gate with Access Serial Key'}
                </button>
              </div>
            )}

            {/* 8. 6-DIGIT ENTRY PIN KEYPAD (FALLBACK #3) */}
            {method === 'pin_code' && (
              <div className="space-y-4">
                <div>
                  <h3 className="font-display text-base font-semibold">6-Digit Entry PIN Keypad</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                    Enter the member’s 6-digit PIN directly to unlock the gate without biometrics or
                    QR. PINs are verified server-side with scrypt and constant-time comparison.
                  </p>
                </div>
                <div className="max-w-xs mx-auto space-y-3">
                  <div>
                    <label
                      htmlFor="pin-member-hint"
                      className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Optional Member Code (only if two members share a PIN)
                    </label>
                    <input
                      id="pin-member-hint"
                      type="text"
                      value={pinMemberCodeHint}
                      onChange={(e) => setPinMemberCodeHint(e.target.value.toUpperCase())}
                      placeholder="Optional e.g. MEM-2684"
                      className="w-full text-center px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <input
                    type="password"
                    maxLength={6}
                    value={pinValue}
                    onChange={(e) => setPinValue(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && pinValue.length === 6) runVerification();
                    }}
                    placeholder="••••••"
                    className="w-full text-center px-4 py-3 text-xl font-mono tracking-[0.4em] tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() => setPinValue((p) => (p.length < 6 ? p + digit : p))}
                        className="py-2.5 text-sm font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setPinValue('')}
                      className="py-2.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinValue((p) => (p.length < 6 ? p + '0' : p))}
                      className="py-2.5 text-sm font-mono font-semibold rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      aria-label="Backspace"
                      onClick={() => setPinValue((p) => p.slice(0, -1))}
                      className="py-2.5 flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Delete className="w-4 h-4" />
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => runVerification()}
                    disabled={scanning || pinValue.length < 6}
                    className="w-full py-2.5 px-4 text-sm font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white transition-colors disabled:opacity-50"
                  >
                    {scanning ? 'Checking PIN...' : 'Unlock Gate with PIN'}
                  </button>
                </div>
              </div>
            )}

            {/* Gate Decision Result Panel */}
            {result && (
              <div
                className={`p-5 rounded-xl border ${
                  result.decision === 'GRANTED'
                    ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30'
                    : 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-start gap-3">
                    {result.decision === 'GRANTED' ? (
                      <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-6 h-6 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div
                        className={`font-display text-base font-bold ${
                          result.decision === 'GRANTED'
                            ? 'text-emerald-800 dark:text-emerald-300'
                            : 'text-red-800 dark:text-red-300'
                        }`}
                      >
                        {result.decision === 'GRANTED'
                          ? 'Access Granted — Turnstile Unlocked'
                          : 'Access Denied — Turnstile Locked'}
                      </div>
                      <div className="text-xs text-slate-700 dark:text-slate-300 mt-1">
                        {result.denyReason
                          ? result.denyReason
                          : `${result.member?.fullName} · ${result.member?.planName} · ${result.member?.accessZones}`}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400 shrink-0">
                    <div>{result.latencyMs} ms</div>
                    <div>Log #{result.logId}</div>
                  </div>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/80 dark:border-slate-700/60 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                  <span>Encrypted Audit Recorded · Entry #{result.logId}</span>
                  {result.member && (
                    <span>
                      Deadline: {result.member.subscriptionEnd} (
                      {result.member.daysRemaining !== null && result.member.daysRemaining >= 0
                        ? `${result.member.daysRemaining}d left`
                        : `${Math.abs(result.member.daysRemaining ?? 0)}d overdue`}
                      )
                    </span>
                  )}
                </div>

                {result.alertTriggered && (
                  <div className="mt-3 pt-2.5 border-t border-red-200 dark:border-red-900/60 flex items-center gap-2 text-xs text-red-700 dark:text-red-300 font-medium">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    Real-time threat alert #{result.alertTriggered.id} dispatched:{' '}
                    {result.alertTriggered.title}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Column: Enrolled Member Roster for Quick Hardware Testing */}
          <div className="lg:col-span-5 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
            <div className="pb-3 border-b border-slate-200 dark:border-slate-800 space-y-2.5">
              <div>
                <h3 className="font-display text-sm font-semibold">
                  Member Credentials Directory (Quick Load)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Click any member to load their Fingerprint, Face, RFID Card, QR, Member Code,
                  Serial Key, or PIN into the active device tab.
                </p>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={rosterSearch}
                  onChange={(e) => setRosterSearch(e.target.value)}
                  placeholder="Search name, MEM-code, serial, card UID, PIN..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80 overflow-y-auto max-h-[430px] mt-1">
              {filteredRoster.map((m) => {
                const isSelected = m.id === selectedMemberId;
                const awaitingPayment =
                  m.biometrics_enrolled === 0 &&
                  m.payment_status &&
                  m.payment_status !== 'confirmed';
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setSelectedMemberId(m.id);
                      setResult(null);
                    }}
                    className={`w-full text-left py-3 px-2.5 transition-colors flex items-center justify-between gap-3 ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-900/50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <img
                        src={
                          m.id % 2 === 0
                            ? '/src/assets/images/member_bw_face_scan_1795793605425.jpg'
                            : '/src/assets/images/member_bw_avatar_alt_1795793604696.jpg'
                        }
                        alt={m.full_name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover grayscale border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {m.full_name}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {m.member_code}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono truncate">
                          {m.serial_code} · PIN {m.pin_hint}
                        </div>
                        {m.rfid_card_uid && (
                          <div className="text-[10px] text-slate-400 font-mono truncate">
                            Card {m.rfid_card_uid}
                            {awaitingPayment
                              ? ' · Awaiting Accounts'
                              : m.biometrics_enrolled === 0
                                ? ' · Code/Card/PIN Ready'
                                : ''}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-xs font-semibold capitalize ${statusTone(m.status)}`}>
                        {m.status.replace('_', ' ')}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {m.subscription_end}
                      </div>
                    </div>
                  </button>
                );
              })}
              {filteredRoster.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-500">
                  No members match “{rosterSearch}”.
                </div>
              )}
            </div>
          </div>
        </div>
        {standalone && <PoweredByKaylixFooter variant="subtle" />}
      </div>
    </div>
  );
};
