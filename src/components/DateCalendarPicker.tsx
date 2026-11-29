import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

interface DateCalendarPickerProps {
  value: string; // YYYY-MM-DD
  onChange: (nextIso: string) => void;
  rangeStart?: string;
  rangeEnd?: string;
  minDate?: string;
  label?: string;
  compact?: boolean;
}

const WEEKDAY_LABELS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTH_NAMES = [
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

function parseIsoParts(iso: string): { year: number; month: number; day: number } {
  const parts = iso.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return { year: parts[0], month: parts[1] - 1, day: parts[2] };
  }
  const now = new Date();
  return { year: now.getUTCFullYear(), month: now.getUTCMonth(), day: now.getUTCDate() };
}

function toIsoDate(year: number, monthIndex: number, day: number): string {
  const m = String(monthIndex + 1).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${year}-${m}-${d}`;
}

export const DateCalendarPicker: React.FC<DateCalendarPickerProps> = ({
  value,
  onChange,
  rangeStart,
  rangeEnd,
  minDate,
  label,
  compact = false,
}) => {
  const initial = parseIsoParts(value);
  const [viewYear, setViewYear] = useState(initial.year);
  const [viewMonth, setViewMonth] = useState(initial.month);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const calendarCells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(viewYear, viewMonth, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(viewYear, viewMonth + 1, 0)).getUTCDate();
    const prevMonthDays = new Date(Date.UTC(viewYear, viewMonth, 0)).getUTCDate();

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];

    // Leading days from previous month
    for (let i = firstWeekday - 1; i >= 0; i--) {
      const day = prevMonthDays - i;
      const pm = viewMonth === 0 ? 11 : viewMonth - 1;
      const py = viewMonth === 0 ? viewYear - 1 : viewYear;
      cells.push({ iso: toIsoDate(py, pm, day), day, inMonth: false });
    }

    // Current month days
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toIsoDate(viewYear, viewMonth, d), day: d, inMonth: true });
    }

    // Trailing days to complete 6 rows (42 cells) or 5 rows (35 cells)
    const totalNeeded = cells.length <= 35 ? 35 : 42;
    let nextDay = 1;
    const nm = viewMonth === 11 ? 0 : viewMonth + 1;
    const ny = viewMonth === 11 ? viewYear + 1 : viewYear;
    while (cells.length < totalNeeded) {
      cells.push({ iso: toIsoDate(ny, nm, nextDay), day: nextDay, inMonth: false });
      nextDay++;
    }

    return cells;
  }, [viewYear, viewMonth]);

  function handlePrevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function handleNextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function handleJumpToday() {
    const p = parseIsoParts(todayIso);
    setViewYear(p.year);
    setViewMonth(p.month);
    if (!minDate || todayIso >= minDate) {
      onChange(todayIso);
    }
  }

  return (
    <div
      className={`rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 ${
        compact ? 'p-3' : 'p-4'
      } space-y-2.5`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <CalendarDays
            className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400 shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {label ? `${label} · ` : ''}
            {MONTH_NAMES[viewMonth]} {viewYear}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={handleJumpToday}
            className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            Today
          </button>
          <button
            type="button"
            aria-label="Previous month"
            onClick={handlePrevMonth}
            className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            aria-label="Next month"
            onClick={handleNextMonth}
            className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_LABELS.map((wd) => (
          <div
            key={wd}
            className="text-[10px] font-medium text-slate-500 dark:text-slate-400 py-1"
          >
            {wd}
          </div>
        ))}
        {calendarCells.map((cell) => {
          const isSelected = cell.iso === value;
          const isRangeEdge =
            (rangeStart && cell.iso === rangeStart) || (rangeEnd && cell.iso === rangeEnd);
          const isInRange =
            Boolean(rangeStart && rangeEnd) &&
            cell.iso > (rangeStart as string) &&
            cell.iso < (rangeEnd as string);
          const isToday = cell.iso === todayIso;
          const isDisabled = Boolean(minDate && cell.iso < minDate);

          return (
            <button
              key={cell.iso}
              type="button"
              disabled={isDisabled}
              onClick={() => {
                onChange(cell.iso);
                if (!cell.inMonth) {
                  const next = parseIsoParts(cell.iso);
                  setViewYear(next.year);
                  setViewMonth(next.month);
                }
              }}
              aria-label={`Select ${cell.iso}`}
              aria-pressed={isSelected}
              className={`h-7 text-[11px] font-mono tabular-nums rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                isDisabled
                  ? 'opacity-30 cursor-not-allowed text-slate-400'
                  : isSelected
                    ? 'bg-blue-700 text-white font-semibold'
                    : isRangeEdge
                      ? 'bg-blue-600/85 text-white font-semibold'
                      : isInRange
                        ? 'bg-blue-100/90 dark:bg-blue-950/60 text-blue-900 dark:text-blue-200 font-medium'
                        : cell.inMonth
                          ? 'text-slate-800 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800'
                          : 'text-slate-400 dark:text-slate-600 hover:bg-slate-200/40 dark:hover:bg-slate-800/40'
              } ${
                isToday && !isSelected && !isRangeEdge
                  ? 'ring-1 ring-blue-500 dark:ring-blue-400'
                  : ''
              }`}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </div>
  );
};
