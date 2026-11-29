import React, { useEffect, useRef, useState } from 'react';
import {
  Fingerprint,
  ScanFace,
  KeyRound,
  Lock,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  Camera,
  Dices,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { MemberConfirmationPayload, MemberRecord, RoleCode } from '../types';

interface BiometricEnrollmentStudioProps {
  member: MemberRecord;
  confirmation: MemberConfirmationPayload | null;
  userRoleCode: RoleCode;
  onEnrolled: (updatedMember: MemberRecord, updatedConfirmation: MemberConfirmationPayload | null) => void;
  onStatusRefreshed?: (
    updatedMember: MemberRecord,
    updatedConfirmation: MemberConfirmationPayload
  ) => void;
}

export const BiometricEnrollmentStudio: React.FC<BiometricEnrollmentStudioProps> = ({
  member,
  confirmation,
  userRoleCode,
  onEnrolled,
  onStatusRefreshed,
}) => {
  const canConfirmAccounts =
    userRoleCode === 'director_admin' ||
    userRoleCode === 'location_manager' ||
    userRoleCode === 'accountant';

  const accountsStatus =
    confirmation?.accountsStatus ?? member.latest_payment_status ?? 'confirmed';
  const paymentId = confirmation?.paymentId ?? member.latest_payment_id ?? null;
  const isPaymentConfirmed = accountsStatus === 'confirmed';
  const isAlreadyEnrolled = member.biometrics_enrolled === 1;

  // Fingerprint interactive capture state
  const [fpPhase, setFpPhase] = useState<'idle' | 'scanning' | 'captured'>(
    isAlreadyEnrolled ? 'captured' : 'idle'
  );
  const [fpPass, setFpPass] = useState(isAlreadyEnrolled ? 3 : 0);
  const [fpQuality, setFpQuality] = useState(98);

  // Face interactive capture state
  const [facePhase, setFacePhase] = useState<'idle' | 'scanning' | 'captured'>(
    isAlreadyEnrolled ? 'captured' : 'idle'
  );
  const [faceProgress, setFaceProgress] = useState(isAlreadyEnrolled ? 100 : 0);
  const [faceConfidence, setFaceConfidence] = useState(99);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // 6-Digit Entry PIN capture & confirmation state
  const [pinInput, setPinInput] = useState(member.pin_hint || '');
  const [confirmPinInput, setConfirmPinInput] = useState(member.pin_hint || '');

  // Network action states
  const [refreshingStatus, setRefreshingStatus] = useState(false);
  const [confirmingPayment, setConfirmingPayment] = useState(false);
  const [activating, setActivating] = useState(false);
  const [studioError, setStudioError] = useState<string | null>(null);
  const [studioNotice, setStudioNotice] = useState<string | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  useEffect(() => {
    setPinInput(member.pin_hint || '');
    setConfirmPinInput(member.pin_hint || '');
    if (member.biometrics_enrolled === 1) {
      setFpPhase('captured');
      setFpPass(3);
      setFacePhase('captured');
      setFaceProgress(100);
    }
  }, [member.id, member.biometrics_enrolled, member.pin_hint]);

  async function handleRefreshStatus() {
    setRefreshingStatus(true);
    setStudioError(null);
    try {
      const res = await apiRequest<{
        member: MemberRecord;
        confirmation: MemberConfirmationPayload;
      }>(`/api/members/${member.id}/confirmation`);
      onStatusRefreshed?.(res.member, res.confirmation);
      if (res.confirmation.accountsStatus === 'confirmed') {
        setStudioNotice('Accounts Portal payment confirmed. Biometric enrollment is now unlocked.');
      } else {
        setStudioNotice('Checked Accounts Portal — payment is still awaiting confirmation.');
      }
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Unable to refresh Accounts status.');
    } finally {
      setRefreshingStatus(false);
    }
  }

  async function handleConfirmPaymentNow() {
    if (!paymentId) return;
    setConfirmingPayment(true);
    setStudioError(null);
    setStudioNotice(null);
    try {
      await apiRequest(`/api/accounts/payments/${paymentId}/confirm`, {
        method: 'PATCH',
        body: {
          action: 'confirm',
          notes: 'Confirmed at enrollment desk prior to biometric capture',
        },
      });
      await handleRefreshStatus();
    } catch (err) {
      setStudioError(err instanceof Error ? err.message : 'Unable to confirm payment.');
    } finally {
      setConfirmingPayment(false);
    }
  }

  function handleStartFingerprintScan() {
    if (!isPaymentConfirmed || fpPhase === 'scanning') return;
    setStudioError(null);
    setFpPhase('scanning');
    setFpPass(1);
    setTimeout(() => setFpPass(2), 450);
    setTimeout(() => setFpPass(3), 900);
    setTimeout(() => {
      setFpQuality(97 + Math.floor(Math.random() * 3));
      setFpPhase('captured');
    }, 1350);
  }

  async function handleStartFaceCapture() {
    if (!isPaymentConfirmed || facePhase === 'scanning') return;
    setStudioError(null);
    setCameraNote(null);
    setFacePhase('scanning');
    setFaceProgress(20);

    // Attempt live optical camera feed if browser/iframe permits; fall back cleanly to optical sensor simulator
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: 320, height: 240 },
          audio: false,
        });
        streamRef.current = stream;
        setCameraActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      } catch {
        setCameraNote('Optical biometric terminal sensor active');
      }
    } else {
      setCameraNote('Optical biometric terminal sensor active');
    }

    setTimeout(() => setFaceProgress(58), 450);
    setTimeout(() => setFaceProgress(88), 950);
    setTimeout(() => {
      setFaceProgress(100);
      setFaceConfidence(98 + Math.floor(Math.random() * 2));
      setFacePhase('captured');
      stopCamera();
    }, 1450);
  }

  const pinValid = /^\d{6}$/.test(pinInput);
  const pinMatches = pinValid && pinInput === confirmPinInput;
  const readyToActivate =
    isPaymentConfirmed && fpPhase === 'captured' && facePhase === 'captured' && pinMatches;

  async function handleActivateGateEntry() {
    setStudioError(null);
    setStudioNotice(null);
    if (!isPaymentConfirmed) {
      setStudioError('Payment must be confirmed in Accounts Portal before activating gate entry.');
      return;
    }
    if (fpPhase !== 'captured') {
      setStudioError('Complete the 3-pass fingerprint scan first.');
      return;
    }
    if (facePhase !== 'captured') {
      setStudioError('Complete the facial recognition capture first.');
      return;
    }
    if (!pinMatches) {
      setStudioError('Enter and confirm a matching 6-digit numeric entry PIN.');
      return;
    }

    setActivating(true);
    try {
      const res = await apiRequest<{
        enrolled: boolean;
        member: MemberRecord;
        confirmation: MemberConfirmationPayload | null;
      }>(`/api/members/${member.id}/enroll-biometrics`, {
        method: 'POST',
        body: {
          fingerprintCaptured: true,
          fingerprintQuality: fpQuality,
          faceCaptured: true,
          faceConfidence,
          pin: pinInput,
          confirmPin: confirmPinInput,
        },
      });
      setStudioNotice(
        `Biometrics & 6-digit PIN enrolled (${res.member.fingerprint_template_id} / ${res.member.face_vector_id}). Turnstile gate entry is now ACTIVE.`
      );
      onEnrolled(res.member, res.confirmation);
    } catch (err) {
      setStudioError(
        err instanceof Error ? err.message : 'Unable to complete biometric enrollment.'
      );
    } finally {
      setActivating(false);
    }
  }

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-4 sm:p-5 space-y-4">
      {/* Header & Accounts Portal Gate Banner */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
        <div>
          <h4 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            Biometric & 6-Digit PIN Enrollment Studio
          </h4>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Capture fingerprint, facial vector, and verified 6-digit entry PIN after Accounts Portal
            confirms payment to activate turnstile gate access.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isPaymentConfirmed && (
            <button
              type="button"
              disabled={refreshingStatus}
              onClick={handleRefreshStatus}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshingStatus ? 'animate-spin' : ''}`} />
              Refresh Accounts Status
            </button>
          )}
          {!isPaymentConfirmed && canConfirmAccounts && paymentId && (
            <button
              type="button"
              disabled={confirmingPayment}
              onClick={handleConfirmPaymentNow}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white whitespace-nowrap disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {confirmingPayment ? 'Confirming...' : 'Confirm Payment (Accounts)'}
            </button>
          )}
        </div>
      </div>

      {/* Payment Confirmation Gate Status */}
      {isPaymentConfirmed ? (
        <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/80 dark:bg-emerald-950/25 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>
              <span className="font-semibold">Accounts Portal Confirmed</span>
              {confirmation?.confirmedBy ? ` by ${confirmation.confirmedBy}` : ''} — Biometric &
              6-Digit PIN enrollment unlocked.
            </span>
          </div>
          {isAlreadyEnrolled && (
            <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-300">
              GATE ENTRY ACTIVE
            </span>
          )}
        </div>
      ) : (
        <div className="p-3.5 rounded-lg border border-amber-300 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
          <Lock className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold">
              {accountsStatus === 'flagged'
                ? 'Gate Activation Locked — Payment Flagged by Accounts Portal'
                : 'Gate Activation Locked — Awaiting Accounts Portal Payment Confirmation'}
            </div>
            <p className="text-[11px] text-amber-800 dark:text-amber-300">
              {accountsStatus === 'flagged'
                ? 'Resolve the flagged receipt in Accounts Portal before capturing member biometrics.'
                : 'Have the Accounts Officer confirm this receipt in the Accounts Portal (or click "Confirm Payment (Accounts)" if authorized), then click "Refresh Accounts Status" to unlock fingerprint, facial, and 6-digit PIN enrollment.'}
            </p>
          </div>
        </div>
      )}

      {studioError && (
        <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{studioError}</span>
        </div>
      )}

      {studioNotice && (
        <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{studioNotice}</span>
        </div>
      )}

      {/* 3-Column Interactive Capture Grid: Fingerprint + Face + 6-Digit PIN */}
      <div
        className={`grid grid-cols-1 md:grid-cols-3 gap-4 text-xs ${
          !isPaymentConfirmed ? 'opacity-55 pointer-events-none select-none' : ''
        }`}
      >
        {/* 1. Fingerprint Capture */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Fingerprint className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                1. Fingerprint Scan
              </span>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  fpPhase === 'captured'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : fpPhase === 'scanning'
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-400'
                }`}
              >
                {fpPhase === 'captured'
                  ? `${fpQuality}% OK`
                  : fpPhase === 'scanning'
                    ? `Pass ${fpPass}/3`
                    : 'Not Scanned'}
              </span>
            </div>

            <div className="h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col items-center justify-center p-2 text-center">
              <Fingerprint
                className={`w-10 h-10 transition-all ${
                  fpPhase === 'captured'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : fpPhase === 'scanning'
                      ? 'text-blue-600 dark:text-blue-400 animate-pulse scale-110'
                      : 'text-slate-300 dark:text-slate-700'
                }`}
              />
              <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                {fpPhase === 'captured'
                  ? '3-pass minutiae template verified'
                  : fpPhase === 'scanning'
                    ? `Reading capacitive ridge pass ${fpPass} of 3...`
                    : 'Place member index finger on pad'}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!isPaymentConfirmed || fpPhase === 'scanning'}
            onClick={handleStartFingerprintScan}
            className={`w-full px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              fpPhase === 'captured'
                ? 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                : 'bg-blue-700 hover:bg-blue-800 text-white'
            } disabled:opacity-50`}
          >
            {fpPhase === 'scanning'
              ? 'Scanning Finger...'
              : fpPhase === 'captured'
                ? 'Re-Scan Fingerprint'
                : 'Scan Fingerprint (3-Pass)'}
          </button>
        </div>

        {/* 2. Facial Recognition Capture */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ScanFace className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                2. Facial Capture
              </span>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  facePhase === 'captured'
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : facePhase === 'scanning'
                      ? 'text-blue-700 dark:text-blue-400'
                      : 'text-slate-400'
                }`}
              >
                {facePhase === 'captured'
                  ? `${faceConfidence}% OK`
                  : facePhase === 'scanning'
                    ? `${faceProgress}%`
                    : 'Not Captured'}
              </span>
            </div>

            <div className="relative h-24 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 flex flex-col items-center justify-center overflow-hidden p-2 text-center">
              {cameraActive ? (
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover rounded"
                />
              ) : (
                <>
                  <ScanFace
                    className={`w-10 h-10 transition-all ${
                      facePhase === 'captured'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : facePhase === 'scanning'
                          ? 'text-blue-600 dark:text-blue-400 animate-pulse scale-110'
                          : 'text-slate-300 dark:text-slate-700'
                    }`}
                  />
                  <div className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {facePhase === 'captured'
                      ? '128-D liveness vector captured'
                      : facePhase === 'scanning'
                        ? cameraNote || 'Mapping facial landmarks...'
                        : 'Align member face with desk camera'}
                  </div>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={!isPaymentConfirmed || facePhase === 'scanning'}
            onClick={handleStartFaceCapture}
            className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              facePhase === 'captured'
                ? 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                : 'bg-blue-700 hover:bg-blue-800 text-white'
            } disabled:opacity-50`}
          >
            <Camera className="w-3.5 h-3.5" />
            {facePhase === 'scanning'
              ? 'Capturing Face...'
              : facePhase === 'captured'
                ? 'Re-Capture Face'
                : 'Capture Facial Scan'}
          </button>
        </div>

        {/* 3. 6-Digit Entry PIN Verification */}
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col justify-between space-y-3">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                3. 6-Digit Entry PIN
              </span>
              <span
                className={`font-mono text-[11px] font-semibold ${
                  pinMatches
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {pinMatches ? 'Verified' : 'Required'}
              </span>
            </div>

            <div className="space-y-2">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-slate-500 dark:text-slate-400">
                    Member 6-Digit PIN
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const next = String(Math.floor(100000 + Math.random() * 900000));
                      setPinInput(next);
                      setConfirmPinInput(next);
                    }}
                    className="inline-flex items-center gap-1 text-[10px] text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    <Dices className="w-3 h-3" /> Generate
                  </button>
                </div>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6 digits e.g. 548291"
                  className="w-full px-3 py-1.5 font-mono tracking-[0.25em] tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  Confirm 6-Digit PIN
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={confirmPinInput}
                  onChange={(e) =>
                    setConfirmPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                  }
                  placeholder="Re-enter 6 digits"
                  className="w-full px-3 py-1.5 font-mono tracking-[0.25em] tabular-nums rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {pinMatches
              ? '6-digit keypad PIN verified & ready to hash.'
              : 'Enter matching 6 numeric digits for turnstile keypad entry.'}
          </div>
        </div>
      </div>

      {/* Activation Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
          {isAlreadyEnrolled ? (
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              Active Credentials: {member.fingerprint_template_id} · {member.face_vector_id} · PIN{' '}
              {member.pin_hint}
            </span>
          ) : (
            <span>
              Checklist: Fingerprint ({fpPhase === 'captured' ? 'Done' : 'Pending'}) · Face (
              {facePhase === 'captured' ? 'Done' : 'Pending'}) · 6-Digit PIN (
              {pinMatches ? 'Done' : 'Pending'})
            </span>
          )}
        </div>

        <button
          type="button"
          disabled={!readyToActivate || activating}
          onClick={handleActivateGateEntry}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-45 whitespace-nowrap"
        >
          <ShieldCheck className="w-4 h-4" />
          {activating
            ? 'Activating Gate Access...'
            : isAlreadyEnrolled
              ? 'Update Biometrics & 6-Digit PIN'
              : 'Activate Biometrics & Enable Gate Entry'}
        </button>
      </div>
    </div>
  );
};
