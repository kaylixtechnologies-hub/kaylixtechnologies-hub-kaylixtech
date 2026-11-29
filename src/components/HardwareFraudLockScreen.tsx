import React, { useState } from 'react';
import {
  ShieldAlert,
  Cpu,
  Lock,
  RefreshCw,
  Phone,
  Globe,
  KeyRound,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { KAYLIX_TECHNOLOGIES_URL } from './BrandIdentity';

export interface HardwareIdentityInfo {
  hardwareId: string;
  motherboardSerial: string;
  motherboardModel: string;
  systemUuid: string;
  biosSerial: string;
  hostname: string;
  platform: string;
  detectionSource: string;
}

export interface LocalPcFraudLockInfo {
  locked: boolean;
  incidentCode: string;
  fraudReason: string;
  attemptedLicenseKey: string;
  registeredHardwareId: string;
  registeredBusinessName: string;
  blockedHardwareId: string;
  blockedMotherboardSerial: string;
  registrySource: string;
  detectedAt: string;
}

interface HardwareFraudLockScreenProps {
  fraudLock: LocalPcFraudLockInfo;
  hardwareIdentity: HardwareIdentityInfo | null;
  onUnlocked: () => void;
  onNavigateAdmin?: () => void;
}

export const HardwareFraudLockScreen: React.FC<HardwareFraudLockScreenProps> = ({
  fraudLock,
  hardwareIdentity,
  onUnlocked,
  onNavigateAdmin,
}) => {
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  async function handleRecheckRegistry() {
    setChecking(true);
    setStatusMsg(null);
    try {
      const status = await apiRequest<{
        fraudLock: LocalPcFraudLockInfo | null;
      }>('/api/license/fraud-status', { skipAuth: true });
      if (!status.fraudLock || !status.fraudLock.locked) {
        onUnlocked();
        return;
      }
      setStatusMsg(
        'This PC remains blocked in the KaylixSoft Anti-Fraud Registry. Contact Kaylix Technologies to verify ownership or lift the block.'
      );
    } catch {
      setStatusMsg('Unable to reach the KaylixSoft License Registry right now.');
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#070B14] text-slate-100 flex flex-col justify-between p-6 lg:p-10">
      <div className="max-w-3xl w-full mx-auto my-auto">
        <div className="rounded-xl border border-red-500/40 bg-[#0F1623] overflow-hidden shadow-2xl">
          <div className="bg-red-950/80 border-b border-red-500/30 px-6 py-5 flex items-start gap-4">
            <div className="w-12 h-12 rounded-lg bg-red-600/20 border border-red-500/40 flex items-center justify-center shrink-0">
              <ShieldAlert className="w-6 h-6 text-red-400" />
            </div>
            <div className="space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-red-300">
                Anti-Fraud Hardware Shield · Incident {fraudLock.incidentCode}
              </div>
              <h1 className="font-display text-xl sm:text-2xl font-bold text-white tracking-tight">
                This PC Has Been Blocked for License Fraud
              </h1>
              <p className="text-xs sm:text-sm text-red-100/85 leading-relaxed">
                KaylixSoft AuthShield detected a Hardware / Motherboard ID mismatch against the
                central License Registry. To protect the original licensed facility, this latest
                unauthorized PC has been locked immediately.
              </p>
            </div>
          </div>

          <div className="p-6 space-y-5">
            <div className="p-4 rounded-lg bg-red-950/30 border border-red-900/60 text-xs text-red-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-red-100 mb-0.5">Security Enforcement Reason</div>
                <div>{fraudLock.fraudReason}</div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div className="p-4 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <Cpu className="w-3.5 h-3.5 text-red-400" />
                  Blocked PC Hardware Fingerprint
                </div>
                <div className="font-mono text-sm font-bold text-red-300 break-all">
                  {fraudLock.blockedHardwareId || hardwareIdentity?.hardwareId || 'UNKNOWN'}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Motherboard: {fraudLock.blockedMotherboardSerial || hardwareIdentity?.motherboardSerial || 'N/A'}
                </div>
                {hardwareIdentity?.motherboardModel && (
                  <div className="text-[11px] text-slate-500 truncate">
                    Board: {hardwareIdentity.motherboardModel}
                  </div>
                )}
              </div>

              <div className="p-4 rounded-lg bg-slate-900/90 border border-slate-800 space-y-2">
                <div className="flex items-center gap-2 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                  <Lock className="w-3.5 h-3.5 text-orange-400" />
                  Conflicting License Record
                </div>
                <div className="font-mono text-sm font-bold text-orange-300 break-all">
                  {fraudLock.attemptedLicenseKey || 'N/A'}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  Authorized PC HWID: {fraudLock.registeredHardwareId || 'Registered Elsewhere'}
                </div>
                <div className="text-[11px] text-slate-500 font-mono">
                  Blocked At: {new Date(fraudLock.detectedAt).toLocaleString()}
                </div>
              </div>
            </div>

            {statusMsg && (
              <div className="p-3 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-300">
                {statusMsg}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleRecheckRegistry}
                  disabled={checking}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-xs font-semibold transition-colors disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checking ? 'animate-spin' : ''}`} />
                  {checking ? 'Checking Registry...' : 'Re-Verify License Status'}
                </button>
                <a
                  href="https://wa.me/2348060395329"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-slate-700 hover:bg-slate-800 text-slate-200 text-xs font-medium"
                >
                  <Phone className="w-3.5 h-3.5 text-emerald-400" />
                  Contact Kaylix Support (+2348060395329)
                </a>
              </div>

              {onNavigateAdmin && (
                <button
                  type="button"
                  onClick={onNavigateAdmin}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white underline underline-offset-4"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Director Registry Admin
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      <footer className="max-w-3xl w-full mx-auto pt-6 text-center text-[11px] text-slate-500 flex flex-wrap items-center justify-center gap-3">
        <span>KaylixSoft AuthShield™ Gymnastic Pro 3.3.1</span>
        <span>·</span>
        <a
          href={KAYLIX_TECHNOLOGIES_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 hover:text-slate-300"
        >
          <Globe className="w-3 h-3" />
          Powered by Kaylix Technologies
        </a>
      </footer>
    </div>
  );
};
