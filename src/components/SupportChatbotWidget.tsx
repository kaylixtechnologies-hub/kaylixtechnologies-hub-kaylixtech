import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Loader2,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { UserProfile } from '../types';

interface BookableClassSummary {
  id: number;
  title: string;
  locationId: number;
  locationName: string;
  city: string;
  eventDate: string;
  startTime: string;
  endTime: string;
  instructor: string;
  zoneLabel: string;
  capacity: number;
  bookedCount: number;
  spotsRemaining: number;
}

interface ChatMessageItem {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: string;
  blockedByPolicy?: boolean;
  bookingConfirmed?: {
    bookingReference: string;
    classTitle: string;
    locationName: string;
    eventDate: string;
    startTime: string;
    endTime: string;
  };
}

interface SupportChatbotWidgetProps {
  user: UserProfile | null;
  activeView: string;
  onBookingCompleted?: () => void;
}

const WELCOME_MESSAGE: ChatMessageItem = {
  id: 'welcome',
  role: 'model',
  text: 'Welcome to KaylixSoft AuthShield Support! I can remember our full conversation to help you compare membership plans, explore club branches, or complete a multi-step class booking. How can I assist you today?',
  timestamp: new Date().toISOString(),
};

const QUICK_PROMPTS = [
  'Help me book a fitness class step-by-step',
  'Compare available membership plans',
  'Which branches and upcoming classes have open spots?',
];

export const SupportChatbotWidget: React.FC<SupportChatbotWidgetProps> = ({
  user,
  activeView,
  onBookingCompleted,
}) => {
  const [open, setOpen] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageItem[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Live class booking drawer state
  const [availableClasses, setAvailableClasses] = useState<BookableClassSummary[]>([]);
  const [showBookingForm, setShowBookingForm] = useState(false);
  const [selectedClassId, setSelectedClassId] = useState<number>(0);
  const [attendeeName, setAttendeeName] = useState(user?.fullName || '');
  const [attendeeEmail, setAttendeeEmail] = useState(user?.email || '');
  const [bookingNotes, setBookingNotes] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (user) {
      setAttendeeName((prev) => prev || user.fullName);
      setAttendeeEmail((prev) => prev || user.email);
    }
  }, [user]);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open, showBookingForm, sending]);

  useEffect(() => {
    if (!open || availableClasses.length > 0) return;
    apiRequest<{ classes: BookableClassSummary[] }>('/api/chat/context', { skipAuth: true })
      .then((res) => {
        const openClasses = (res.classes || []).filter((c) => c.spotsRemaining > 0);
        setAvailableClasses(openClasses);
        if (openClasses.length > 0 && !selectedClassId) {
          setSelectedClassId(openClasses[0].id);
        }
      })
      .catch(() => {
        // ignore initial context load failure
      });
  }, [open, availableClasses.length, selectedClassId]);

  function resetConversation() {
    setSessionId(undefined);
    setMessages([{ ...WELCOME_MESSAGE, timestamp: new Date().toISOString() }]);
    setErrorMsg(null);
    setShowBookingForm(false);
  }

  async function sendMessage(textOverride?: string) {
    const clean = (textOverride ?? input).trim();
    if (!clean || sending) return;

    setErrorMsg(null);
    if (!textOverride) setInput('');

    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString(),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    setSending(true);

    try {
      const historyForServer = nextMessages
        .filter((m) => m.id !== 'welcome')
        .slice(-16)
        .map((m) => ({ role: m.role, text: m.text }));

      const res = await apiRequest<{
        sessionId: string;
        reply: string;
        blockedByPolicy: boolean;
        matchedClasses: BookableClassSummary[];
      }>('/api/chat/message', {
        method: 'POST',
        body: JSON.stringify({
          sessionId,
          message: clean,
          history: historyForServer.slice(0, -1),
          activeView,
        }),
      });

      setSessionId(res.sessionId);
      setMessages((prev) => [
        ...prev,
        {
          id: `m_${Date.now()}`,
          role: 'model',
          text: res.reply,
          timestamp: new Date().toISOString(),
          blockedByPolicy: res.blockedByPolicy,
        },
      ]);

      if (res.matchedClasses && res.matchedClasses.length > 0) {
        setAvailableClasses(res.matchedClasses);
        setSelectedClassId(res.matchedClasses[0].id);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to reach support agent.');
      }
    } finally {
      setSending(false);
    }
  }

  async function handleConfirmBooking(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedClassId || bookingBusy) return;
    setBookingBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        status: string;
        booking: {
          bookingReference: string;
          scheduleId: number;
          classTitle: string;
          locationName: string;
          eventDate: string;
          startTime: string;
          endTime: string;
          attendeeName: string;
          attendeeEmail: string;
          spotsRemaining: number;
        };
      }>('/api/chat/book-class', {
        method: 'POST',
        body: JSON.stringify({
          scheduleId: selectedClassId,
          attendeeName,
          attendeeEmail,
          notes: bookingNotes,
        }),
      });

      const b = res.booking;
      setShowBookingForm(false);
      setBookingNotes('');
      setAvailableClasses((prev) =>
        prev.map((c) => (c.id === b.scheduleId ? { ...c, spotsRemaining: b.spotsRemaining } : c))
      );
      setMessages((prev) => [
        ...prev,
        {
          id: `bk_${Date.now()}`,
          role: 'model',
          text: `Your booking is confirmed! Reference ${b.bookingReference} has been reserved for ${b.attendeeName} (${b.attendeeEmail}) in "${b.classTitle}" at ${b.locationName} on ${b.eventDate} (${b.startTime}–${b.endTime}). Let me know if you would like to book another session!`,
          timestamp: new Date().toISOString(),
          bookingConfirmed: {
            bookingReference: b.bookingReference,
            classTitle: b.classTitle,
            locationName: b.locationName,
            eventDate: b.eventDate,
            startTime: b.startTime,
            endTime: b.endTime,
          },
        },
      ]);
      onBookingCompleted?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Booking could not be completed.');
    } finally {
      setBookingBusy(false);
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end">
      {open && (
        <div
          role="dialog"
          aria-label="KaylixSoft AuthShield Support & Booking Chatbot"
          className="mb-3 w-[396px] max-w-[calc(100vw-2rem)] h-[580px] max-h-[calc(100vh-6rem)] bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3.5 bg-gradient-to-r from-[#0A0A0A] via-[#0E2B6B] to-[#1D4ED8] text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-lg bg-orange-500/20 border border-orange-400/40 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-orange-400" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-display font-bold tracking-tight truncate">
                  KaylixSoft AuthShield Assistant
                </div>
                <div className="text-[11px] text-blue-200 truncate">
                  {user ? `${user.fullName} · ${activeView}` : `Guest · ${activeView}`}
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={resetConversation}
                title="Start new conversation"
                className="p-1.5 rounded-lg hover:bg-white/15 text-blue-100 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close support chat"
                className="p-1.5 rounded-lg hover:bg-white/15 text-blue-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Policy Guardrail Strip */}
          <div className="px-3.5 py-2 bg-slate-50 dark:bg-slate-900/90 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
            <span className="truncate">
              Multi-step bookings & club support · No license or code generation
            </span>
            {availableClasses.length > 0 && (
              <button
                type="button"
                onClick={() => setShowBookingForm((v) => !v)}
                className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-orange-500/10 text-orange-700 dark:text-orange-400 font-medium hover:bg-orange-500/20"
              >
                <CalendarCheck className="w-3 h-3" />
                {showBookingForm ? 'Hide Booking' : 'Book Class'}
              </button>
            )}
          </div>

          {/* Messages */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/50 dark:bg-[#090D16]/60">
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                  <div
                    className={`max-w-[86%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-blue-700 text-white rounded-br-sm'
                        : msg.blockedByPolicy
                          ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-950 dark:text-amber-100 rounded-bl-sm'
                          : 'bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 rounded-bl-sm shadow-xs'
                    }`}
                  >
                    {msg.blockedByPolicy && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 mb-1">
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                        Policy Restriction Enforced
                      </div>
                    )}
                    {msg.bookingConfirmed && (
                      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 mb-1">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        Confirmed · {msg.bookingConfirmed.bookingReference}
                      </div>
                    )}
                    {msg.text}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex justify-start">
                <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-[#131C2E] border border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-600" />
                  Checking live club schedule...
                </div>
              </div>
            )}

            {/* Quick Start Prompts (only on fresh conversation) */}
            {messages.length === 1 && !sending && (
              <div className="pt-1 flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendMessage(prompt)}
                    className="text-left text-[11px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-400 transition-colors"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {/* Inline Multi-Step Class Booking Confirmation Panel */}
            {showBookingForm && availableClasses.length > 0 && (
              <form
                onSubmit={handleConfirmBooking}
                className="p-3 rounded-xl bg-white dark:bg-[#131C2E] border border-blue-200 dark:border-blue-900/70 space-y-2.5 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <CalendarCheck className="w-3.5 h-3.5 text-orange-500" />
                    Confirm Class Reservation
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowBookingForm(false)}
                    className="text-[11px] text-slate-400 hover:text-slate-600"
                  >
                    Cancel
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    Select Scheduled Class
                  </label>
                  <select
                    value={selectedClassId}
                    onChange={(e) => setSelectedClassId(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {availableClasses.map((cls) => (
                      <option key={cls.id} value={cls.id} disabled={cls.spotsRemaining <= 0}>
                        #{cls.id} {cls.title} · {cls.locationName} ({cls.eventDate} {cls.startTime}) ·{' '}
                        {cls.spotsRemaining} left
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Attendee full name"
                    value={attendeeName}
                    onChange={(e) => setAttendeeName(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    type="email"
                    required
                    placeholder="Confirmation email"
                    value={attendeeEmail}
                    onChange={(e) => setAttendeeEmail(e.target.value)}
                    className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <input
                  type="text"
                  placeholder="Optional goal or equipment preference"
                  value={bookingNotes}
                  onChange={(e) => setBookingNotes(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />

                <button
                  type="submit"
                  disabled={bookingBusy}
                  className="w-full py-2 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  {bookingBusy ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Reserving Spot...
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm Booking Now
                    </>
                  )}
                </button>
              </form>
            )}

            {errorMsg && (
              <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300">
                {errorMsg}
              </div>
            )}
          </div>

          {/* Input Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="p-3 bg-white dark:bg-[#0F1623] border-t border-slate-200 dark:border-slate-800 flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about classes, plans, or multi-step bookings..."
              maxLength={2000}
              disabled={sending}
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-50 transition-colors shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating Launcher Button */}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-2 px-4 py-3 rounded-full bg-gradient-to-r from-[#0A0A0A] via-[#0E2B6B] to-[#1D4ED8] text-white shadow-xl hover:shadow-2xl border border-orange-500/40 transition-transform hover:scale-[1.02]"
      >
        <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse" />
        <MessageSquare className="w-4 h-4 text-orange-400" />
        <span className="text-xs font-display font-semibold whitespace-nowrap">
          {open ? 'Hide Assistant' : 'Support & Booking'}
        </span>
      </button>
    </div>
  );
};
