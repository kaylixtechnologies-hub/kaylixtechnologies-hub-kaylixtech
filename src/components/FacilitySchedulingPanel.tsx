import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Dumbbell,
  UserCheck,
  Flame,
  Plus,
  Trash2,
  X,
  Clock,
  MapPin,
  Users,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { DateCalendarPicker } from './DateCalendarPicker';
import type {
  FacilityScheduleEvent,
  HourlyTrafficPoint,
  ScheduleEventType,
} from '../types';

interface ScheduleLocationOption {
  id: number;
  code: string;
  name: string;
  city: string;
}

interface FacilitySchedulingPanelProps {
  onDataChanged?: () => void;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const EVENT_TYPE_META: Record<
  ScheduleEventType,
  {
    label: string;
    shortLabel: string;
    barClass: string;
    iconClass: string;
    tileClass: string;
    activeTabClass: string;
  }
> = {
  class: {
    label: 'Gym Class',
    shortLabel: 'Classes',
    barClass:
      'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-200 border border-blue-200/80 dark:border-blue-900/70',
    iconClass: 'text-blue-700 dark:text-blue-400',
    tileClass: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200/80 dark:border-blue-900/70',
    activeTabClass:
      'bg-blue-50 dark:bg-blue-950/60 border-blue-300 dark:border-blue-800 text-blue-900 dark:text-blue-200',
  },
  shift: {
    label: 'Staff Shift',
    shortLabel: 'Staff Shifts',
    barClass:
      'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200/80 dark:border-emerald-900/70',
    iconClass: 'text-emerald-700 dark:text-emerald-400',
    tileClass:
      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200/80 dark:border-emerald-900/70',
    activeTabClass:
      'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200',
  },
  peak_hour: {
    label: 'Peak Usage Hour',
    shortLabel: 'Peak Hours',
    barClass:
      'bg-amber-50 dark:bg-amber-950/60 text-amber-900 dark:text-amber-200 border border-amber-200/80 dark:border-amber-900/70',
    iconClass: 'text-amber-700 dark:text-amber-400',
    tileClass: 'bg-amber-50 dark:bg-amber-950/50 border-amber-200/80 dark:border-amber-900/70',
    activeTabClass:
      'bg-amber-50 dark:bg-amber-950/60 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200',
  },
};

function toIsoDate(year: number, monthIdx: number, day: number): string {
  return `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function formatReadableDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function EventTypeIcon({
  type,
  className = 'w-3.5 h-3.5',
}: {
  type: ScheduleEventType;
  className?: string;
}) {
  if (type === 'class') return <Dumbbell className={className} aria-hidden="true" />;
  if (type === 'shift') return <UserCheck className={className} aria-hidden="true" />;
  return <Flame className={className} aria-hidden="true" />;
}

export const FacilitySchedulingPanel: React.FC<FacilitySchedulingPanelProps> = ({
  onDataChanged,
}) => {
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const initialDateParts = useMemo(() => {
    const [y, m] = todayIso.split('-').map(Number);
    return { year: y, month: m - 1 };
  }, [todayIso]);

  const [viewYear, setViewYear] = useState(initialDateParts.year);
  const [viewMonth, setViewMonth] = useState(initialDateParts.month);
  const [selectedDate, setSelectedDate] = useState(todayIso);

  const [events, setEvents] = useState<FacilityScheduleEvent[]>([]);
  const [locations, setLocations] = useState<ScheduleLocationOption[]>([]);
  const [hourlyTraffic, setHourlyTraffic] = useState<HourlyTrafficPoint[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [locationFilter, setLocationFilter] = useState<string>('ALL');
  const [typeFilter, setTypeFilter] = useState<'ALL' | ScheduleEventType>('ALL');

  // Create Event Form State
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [formType, setFormType] = useState<ScheduleEventType>('class');
  const [formLocationId, setFormLocationId] = useState<number>(1);
  const [formTitle, setFormTitle] = useState('');
  const [formDate, setFormDate] = useState(todayIso);
  const [formStartTime, setFormStartTime] = useState('09:00');
  const [formEndTime, setFormEndTime] = useState('10:00');
  const [formPerson, setFormPerson] = useState('');
  const [formZone, setFormZone] = useState('Studio A — Performance Turf');
  const [formCapacity, setFormCapacity] = useState('24');
  const [formBooked, setFormBooked] = useState('0');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const activeMonthStr = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}`;

  const loadSchedule = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      qs.set('month', activeMonthStr);
      if (locationFilter !== 'ALL') qs.set('locationId', locationFilter);
      const res = await apiRequest<{
        canManage: boolean;
        events: FacilityScheduleEvent[];
        locations: ScheduleLocationOption[];
        hourlyTraffic: HourlyTrafficPoint[];
      }>(`/api/schedule?${qs.toString()}`);

      setCanManage(res.canManage);
      setEvents(res.events);
      setLocations(res.locations);
      setHourlyTraffic(res.hourlyTraffic);
      if (res.locations.length > 0) {
        setFormLocationId((prev) =>
          res.locations.some((l) => l.id === prev) ? prev : res.locations[0].id
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load facility schedule.');
    } finally {
      setLoading(false);
    }
  }, [activeMonthStr, locationFilter]);

  useEffect(() => {
    loadSchedule();
  }, [loadSchedule]);

  const filteredEvents = useMemo(() => {
    if (typeFilter === 'ALL') return events;
    return events.filter((e) => e.event_type === typeFilter);
  }, [events, typeFilter]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, FacilityScheduleEvent[]>();
    for (const ev of filteredEvents) {
      const existing = map.get(ev.event_date) ?? [];
      existing.push(ev);
      map.set(ev.event_date, existing);
    }
    return map;
  }, [filteredEvents]);

  const selectedDayEvents = useMemo(
    () => eventsByDate.get(selectedDate) ?? [],
    [eventsByDate, selectedDate]
  );

  const typeCounts = useMemo(() => {
    const counts = { class: 0, shift: 0, peak_hour: 0 };
    for (const ev of events) {
      counts[ev.event_type] += 1;
    }
    return counts;
  }, [events]);

  const calendarDays = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const prevMonthDays = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = firstWeekday - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({ iso: toIsoDate(py, pm, day), day, inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d, inMonth: true });
    }
    const targetLen = cells.length <= 35 ? 35 : 42;
    let nd = 1;
    const nm = viewMonth === 11 ? 0 : viewMonth + 1;
    const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
    while (cells.length < targetLen) {
      cells.push({ iso: toIsoDate(ny, nm, nd), day: nd, inMonth: false });
      nd++;
    }
    return cells;
  }, [viewYear, viewMonth]);

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function jumpToToday() {
    setViewYear(initialDateParts.year);
    setViewMonth(initialDateParts.month);
    setSelectedDate(todayIso);
  }

  function openCreateForDate(dateIso: string, defaultType: ScheduleEventType = 'class') {
    setFormDate(dateIso);
    setFormType(defaultType);
    if (defaultType === 'class') {
      setFormZone('Studio A — Performance Turf');
      setFormCapacity('24');
      setFormBooked('0');
      setFormStartTime('09:00');
      setFormEndTime('10:00');
    } else if (defaultType === 'shift') {
      setFormZone('Main Lobby & Turnstiles');
      setFormCapacity('2');
      setFormBooked('2');
      setFormStartTime('08:00');
      setFormEndTime('16:00');
    } else {
      setFormZone('All Training Floors');
      setFormCapacity('140');
      setFormBooked('115');
      setFormStartTime('17:30');
      setFormEndTime('20:00');
    }
    setFormTitle('');
    setFormPerson('');
    setFormNotes('');
    setShowCreateModal(true);
  }

  async function handleCreateEvent(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/schedule', {
        method: 'POST',
        body: {
          locationId: formLocationId,
          eventType: formType,
          title: formTitle,
          eventDate: formDate,
          startTime: formStartTime,
          endTime: formEndTime,
          assignedPerson: formPerson,
          zoneLabel: formZone,
          capacity: Number(formCapacity) || 0,
          bookedCount: Number(formBooked) || 0,
          notes: formNotes,
        },
      });
      setShowCreateModal(false);
      setSelectedDate(formDate);
      const [fy, fm] = formDate.split('-').map(Number);
      if (fy && fm) {
        setViewYear(fy);
        setViewMonth(fm - 1);
      }
      setNotice(`Scheduled "${formTitle}" for ${formDate}.`);
      await loadSchedule();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save schedule event.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStatusUpdate(
    eventId: number,
    nextStatus: FacilityScheduleEvent['status']
  ) {
    setError(null);
    try {
      await apiRequest(`/api/schedule/${eventId}`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      await loadSchedule();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update schedule status.');
    }
  }

  async function handleDeleteEvent(eventId: number, title: string) {
    setError(null);
    try {
      await apiRequest(`/api/schedule/${eventId}`, { method: 'DELETE' });
      setNotice(`Removed "${title}" from the facility calendar.`);
      await loadSchedule();
      onDataChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete schedule event.');
    }
  }

  const maxTrafficVal = useMemo(() => {
    let m = 1;
    for (const pt of hourlyTraffic) {
      const score = pt.scheduledLoad + pt.loggedCheckIns * 8;
      if (score > m) m = score;
    }
    return m;
  }, [hourlyTraffic]);

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            Facility Scheduling & Shared Operations Calendar
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Coordinate group gym classes, staff coverage shifts, and peak traffic windows across
            authorized club branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter schedule by gym branch"
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100"
          >
            <option value="ALL">All Authorized Branches</option>
            {locations.map((loc) => (
              <option key={loc.id} value={String(loc.id)}>
                {loc.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={loadSchedule}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Refresh
          </button>

          {canManage && (
            <button
              type="button"
              onClick={() => openCreateForDate(selectedDate, 'class')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Schedule Event
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 text-xs rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {notice && (
        <div className="p-3.5 text-xs rounded-lg border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-0.5 hover:opacity-75"
            aria-label="Dismiss notice"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Main 2-Column Interactive Calendar + Selected Day Agenda */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Shared Interactive Monthly Calendar */}
        <section className="xl:col-span-8 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CalendarDays
                className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0"
                aria-hidden="true"
              />
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                {MONTHS[viewMonth]} {viewYear}
              </h3>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={jumpToToday}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Previous month"
                onClick={prevMonth}
                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={nextMonth}
                className="p-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Interactive Category Filter Bar */}
          <div
            role="group"
            aria-label="Filter calendar by schedule category"
            className="flex flex-wrap items-center gap-1.5 pb-3 border-b border-slate-100 dark:border-slate-800/80"
          >
            <button
              type="button"
              aria-pressed={typeFilter === 'ALL'}
              onClick={() => setTypeFilter('ALL')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                typeFilter === 'ALL'
                  ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
              }`}
            >
              <span>All Events</span>
              <span className="font-mono tabular-nums text-[11px] opacity-75">
                {events.length}
              </span>
            </button>

            {(['class', 'shift', 'peak_hour'] as ScheduleEventType[]).map((type) => {
              const meta = EVENT_TYPE_META[type];
              const isActive = typeFilter === type;
              return (
                <button
                  key={type}
                  type="button"
                  aria-pressed={isActive}
                  onClick={() => setTypeFilter(isActive ? 'ALL' : type)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? meta.activeTabClass
                      : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <EventTypeIcon type={type} className={`w-3.5 h-3.5 shrink-0 ${meta.iconClass}`} />
                  <span>{meta.shortLabel}</span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {typeCounts[type]}
                  </span>
                </button>
              );
            })}
          </div>

          {/* 7-Column Calendar Grid */}
          <div className="overflow-x-auto">
            <div className="min-w-[600px]">
              <div className="grid grid-cols-7 gap-1.5 mb-1.5">
                {WEEKDAYS.map((wd) => (
                  <div
                    key={wd}
                    className="text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400 py-1"
                  >
                    {wd}
                  </div>
                ))}
              </div>

              {loading ? (
                <div className="py-20 text-center text-xs text-slate-400">
                  Loading shared facility calendar...
                </div>
              ) : (
                <div className="grid grid-cols-7 gap-1.5">
                  {calendarDays.map((cell) => {
                    const dayEvents = eventsByDate.get(cell.iso) ?? [];
                    const isSelected = cell.iso === selectedDate;
                    const isToday = cell.iso === todayIso;
                    return (
                      <button
                        key={cell.iso}
                        type="button"
                        onClick={() => {
                          setSelectedDate(cell.iso);
                          if (!cell.inMonth) {
                            const [y, m] = cell.iso.split('-').map(Number);
                            if (y && m) {
                              setViewYear(y);
                              setViewMonth(m - 1);
                            }
                          }
                        }}
                        className={`min-h-[96px] p-1.5 rounded-lg border text-left flex flex-col justify-start gap-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                          isSelected
                            ? 'border-blue-600 dark:border-blue-500 bg-blue-50/40 dark:bg-blue-950/25'
                            : cell.inMonth
                              ? 'border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0D1320] hover:bg-slate-50 dark:hover:bg-slate-900/60'
                              : 'border-slate-100 dark:border-slate-800/50 bg-slate-50/60 dark:bg-slate-950/30 opacity-60 hover:opacity-85'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span
                            className={`text-[11px] font-mono tabular-nums px-1.5 py-0.5 rounded-md ${
                              isToday
                                ? 'bg-blue-700 text-white font-semibold'
                                : isSelected
                                  ? 'text-blue-700 dark:text-blue-300 font-semibold'
                                  : 'text-slate-700 dark:text-slate-300'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {dayEvents.length > 0 && (
                            <span className="text-[10px] font-mono tabular-nums text-slate-400 dark:text-slate-500">
                              {dayEvents.length}
                            </span>
                          )}
                        </div>

                        <div className="space-y-1 w-full">
                          {dayEvents.slice(0, 3).map((ev) => {
                            const meta = EVENT_TYPE_META[ev.event_type];
                            return (
                              <div
                                key={ev.id}
                                className={`px-1.5 py-0.5 rounded text-[10px] leading-tight truncate flex items-center gap-1 ${meta.barClass}`}
                              >
                                <span className="font-mono tabular-nums shrink-0 opacity-80">
                                  {ev.start_time}
                                </span>
                                <span className="truncate font-medium">{ev.title}</span>
                              </div>
                            );
                          })}
                          {dayEvents.length > 3 && (
                            <div className="text-[10px] font-medium text-slate-500 dark:text-slate-400 pl-1">
                              +{dayEvents.length - 3} more
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Selected Day Schedule Inspector */}
        <aside className="xl:col-span-4 bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <div className="text-[11px] font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {selectedDate}
              </div>
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                {formatReadableDate(selectedDate)}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedDayEvents.length}{' '}
                {selectedDayEvents.length === 1 ? 'scheduled item' : 'scheduled items'}
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => openCreateForDate(selectedDate, 'class')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add
              </button>
            )}
          </div>

          {selectedDayEvents.length === 0 ? (
            <div className="py-10 text-center space-y-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                No classes, staff shifts, or peak windows scheduled on {selectedDate}.
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => openCreateForDate(selectedDate, 'class')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white whitespace-nowrap"
                  >
                    + Gym Class
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateForDate(selectedDate, 'shift')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    + Staff Shift
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateForDate(selectedDate, 'peak_hour')}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                  >
                    + Peak Window
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3 max-h-[560px] overflow-y-auto pr-0.5">
              {selectedDayEvents.map((ev) => {
                const meta = EVENT_TYPE_META[ev.event_type];
                const utilization =
                  ev.capacity > 0 ? Math.min(100, Math.round((ev.booked_count / ev.capacity) * 100)) : 0;
                return (
                  <div
                    key={ev.id}
                    className="p-3.5 rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center justify-center w-7 h-7 rounded-md border shrink-0 mt-0.5 ${meta.tileClass}`}
                        >
                          <EventTypeIcon
                            type={ev.event_type}
                            className={`w-3.5 h-3.5 ${meta.iconClass}`}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] whitespace-nowrap">
                            <span className={`font-semibold ${meta.iconClass}`}>{meta.label}</span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                              {ev.start_time} – {ev.end_time}
                            </span>
                          </div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                            {ev.title}
                          </div>
                        </div>
                      </div>

                      {canManage && (
                        <button
                          type="button"
                          aria-label={`Delete ${ev.title}`}
                          onClick={() => handleDeleteEvent(ev.id, ev.title)}
                          className="p-1 text-slate-400 hover:text-red-600 dark:hover:text-red-400 shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                      <div className="flex items-center gap-1.5">
                        <MapPin className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {ev.location_name} · {ev.zone_label}
                        </span>
                      </div>
                      {ev.assigned_person && (
                        <div className="flex items-center gap-1.5">
                          <Users className="w-3 h-3 text-slate-400 shrink-0" aria-hidden="true" />
                          <span className="truncate">{ev.assigned_person}</span>
                        </div>
                      )}
                    </div>

                    {ev.capacity > 0 && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span>
                            {ev.event_type === 'class'
                              ? 'Enrolled'
                              : ev.event_type === 'peak_hour'
                                ? 'Projected Traffic'
                                : 'Staff Assigned'}
                          </span>
                          <span>
                            {ev.booked_count} / {ev.capacity} ({utilization}%)
                          </span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              ev.event_type === 'peak_hour'
                                ? 'bg-amber-500'
                                : ev.event_type === 'shift'
                                  ? 'bg-emerald-600'
                                  : 'bg-blue-600'
                            }`}
                            style={{ width: `${utilization}%` }}
                          />
                        </div>
                      </div>
                    )}

                    {ev.notes && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        {ev.notes}
                      </p>
                    )}

                    <div className="flex items-center justify-between pt-1.5 border-t border-slate-200/60 dark:border-slate-800/80 text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 capitalize">
                        Status: <strong className="text-slate-800 dark:text-slate-200">{ev.status.replace('_', ' ')}</strong>
                      </span>
                      {canManage && (
                        <select
                          aria-label={`Change status for ${ev.title}`}
                          value={ev.status}
                          onChange={(e) =>
                            handleStatusUpdate(
                              ev.id,
                              e.target.value as FacilityScheduleEvent['status']
                            )
                          }
                          className="px-2 py-0.5 text-[11px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
                        >
                          <option value="scheduled">Scheduled</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>

      {/* Peak Usage Hours Profile */}
      <section className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Peak Usage Hours & Turnstile Demand Profile (6:00 AM – 10:00 PM)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Combines scheduled peak windows, class load, and verified turnstile check-ins to guide
              staff shift allocation.
            </p>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500" /> Peak Rush Window
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 dark:bg-blue-500" /> Standard / Class Load
            </span>
          </div>
        </div>

        <div className="grid grid-cols-17 gap-1.5 items-end h-32 pt-2">
          {hourlyTraffic.map((pt) => {
            const score = pt.scheduledLoad + pt.loggedCheckIns * 8;
            const pct = score > 0 ? Math.max(12, Math.round((score / maxTrafficVal) * 100)) : 6;
            return (
              <div
                key={pt.hour}
                title={`${pt.label}: ${pt.scheduledLoad} scheduled load · ${pt.loggedCheckIns} logged check-ins`}
                className="flex flex-col items-center gap-1.5 h-full justify-end"
              >
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    className={`w-full max-w-[26px] rounded-t-sm transition-all ${
                      pt.isPeakWindow
                        ? 'bg-amber-500 dark:bg-amber-500/90'
                        : score > 0
                          ? 'bg-blue-600/80 dark:bg-blue-500/80'
                          : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {pt.label}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Schedule Event Modal */}
      {showCreateModal && canManage && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateEvent}
            className="bg-white dark:bg-[#0F1623] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-6 space-y-5 my-8"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Schedule Facility Event
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Add a gym class, staff shift, or peak traffic window to the shared calendar.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setShowCreateModal(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">Category</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['class', 'shift', 'peak_hour'] as ScheduleEventType[]).map((t) => {
                      const meta = EVENT_TYPE_META[t];
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => setFormType(t)}
                          className={`px-2 py-2 text-[11px] font-medium rounded-lg border transition-colors whitespace-nowrap ${
                            formType === t
                              ? meta.activeTabClass
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {meta.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Title</label>
                  <input
                    type="text"
                    required
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder={
                      formType === 'class'
                        ? 'e.g. Afternoon HIIT Circuit'
                        : formType === 'shift'
                          ? 'e.g. Morning Front Desk Shift'
                          : 'e.g. Friday Evening Rush'
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Gym Branch</label>
                  <select
                    value={formLocationId}
                    onChange={(e) => setFormLocationId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" /> Start Time
                      </span>
                    </label>
                    <input
                      type="time"
                      required
                      value={formStartTime}
                      onChange={(e) => setFormStartTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" aria-hidden="true" /> End Time
                      </span>
                    </label>
                    <input
                      type="time"
                      required
                      value={formEndTime}
                      onChange={(e) => setFormEndTime(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">
                    {formType === 'class'
                      ? 'Instructor / Coach'
                      : formType === 'shift'
                        ? 'Assigned Staff'
                        : 'Gate / Operations Note'}
                  </label>
                  <input
                    type="text"
                    value={formPerson}
                    onChange={(e) => setFormPerson(e.target.value)}
                    placeholder={
                      formType === 'class'
                        ? 'e.g. Coach Tunde Balogun'
                        : formType === 'shift'
                          ? 'e.g. David Chen · Maya Lin'
                          : 'e.g. Turnstiles A1 & A2 Express'
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium mb-1">Studio / Zone</label>
                    <input
                      type="text"
                      value={formZone}
                      onChange={(e) => setFormZone(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        {formType === 'shift' ? 'Staff' : 'Capacity'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={2000}
                        value={formCapacity}
                        onChange={(e) => setFormCapacity(e.target.value)}
                        className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        {formType === 'peak_hour' ? 'Est.' : 'Booked'}
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={2000}
                        value={formBooked}
                        onChange={(e) => setFormBooked(e.target.value)}
                        className="w-full px-2 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Select Event Date (<span className="font-mono">{formDate}</span>)
                  </label>
                  <DateCalendarPicker value={formDate} onChange={setFormDate} compact />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Operational Notes</label>
                  <textarea
                    rows={3}
                    value={formNotes}
                    onChange={(e) => setFormNotes(e.target.value)}
                    placeholder="Equipment setup, biometric turnstile notes, or class focus..."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 resize-none"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-700 hover:bg-blue-800 text-white disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save to Calendar'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
