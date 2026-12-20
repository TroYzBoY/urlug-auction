"use client";

import { useId, useState } from "react";
import { t } from "@/lib/copy";

/**
 * A date — and, with `withTime`, a time — chosen from Mongolian-labelled
 * selects instead of the browser's own picker.
 *
 * The native `<input type="date">` takes its format from the browser's UI
 * language, so most people here were shown "mm/dd/yyyy" and a calendar that
 * walks month by month: thirty years back to a birthday is three hundred and
 * sixty clicks. Selects read "Он / Сар / Өдөр" everywhere, and on a phone
 * each one opens the system wheel.
 *
 * What the form submits is unchanged: one hidden field under `name`, holding
 * `YYYY-MM-DD` (or `YYYY-MM-DDTHH:mm`) once every part is chosen and empty
 * until then — so the server's own checks, which a select cannot replace,
 * still decide.
 */
export function DateSelect({
  name,
  defaultValue = "",
  fromYear,
  toYear,
  withTime = false,
  disabled = false,
  labelledBy,
  selectClassName,
}: {
  name: string;
  /** `YYYY-MM-DD`, or `YYYY-MM-DDTHH:mm` with `withTime`. */
  defaultValue?: string;
  /** The years offered, listed from `fromYear` toward `toYear`. */
  fromYear: number;
  toYear: number;
  withTime?: boolean;
  /** Shown but not changeable — the value is still submitted. */
  disabled?: boolean;
  /** The id of the visible label, for the group's accessible name. */
  labelledBy?: string;
  selectClassName: string;
}) {
  const initial = parse(defaultValue);
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [day, setDay] = useState(initial.day);
  const [hour, setHour] = useState(initial.hour);
  const [minute, setMinute] = useState(initial.minute);
  const groupId = useId();

  const days = daysIn(year, month);
  /* A 31st that the newly chosen month does not have is dropped, not kept. */
  const dayValue = day && Number(day) > days ? "" : day;

  const date = year && month && dayValue ? `${year}-${month}-${dayValue}` : "";
  const value = withTime
    ? date && hour && minute
      ? `${date}T${hour}:${minute}`
      : ""
    : date;

  const step = fromYear <= toYear ? 1 : -1;
  const years = Array.from(
    { length: Math.abs(toYear - fromYear) + 1 },
    (_, i) => fromYear + i * step,
  );

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      id={groupId}
      className="flex flex-wrap gap-2"
    >
      <input type="hidden" name={name} value={value} />
      <div className="grid min-w-0 flex-[3_1_15rem] grid-cols-[1.15fr_1fr_0.85fr] gap-2">
        <Part
          label={t.date.year}
          value={year}
          onChange={setYear}
          disabled={disabled}
          className={selectClassName}
          options={years.map((y) => [String(y), String(y)])}
        />
        <Part
          label={t.date.month}
          value={month}
          onChange={setMonth}
          disabled={disabled}
          className={selectClassName}
          options={range(1, 12).map((m) => [pad(m), t.date.monthName(m)])}
        />
        <Part
          label={t.date.day}
          value={dayValue}
          onChange={setDay}
          disabled={disabled}
          className={selectClassName}
          options={range(1, days).map((d) => [pad(d), String(d)])}
        />
      </div>
      {withTime && (
        <div className="grid min-w-0 flex-[2_1_9rem] grid-cols-2 gap-2">
          <Part
            label={t.date.hour}
            value={hour}
            onChange={setHour}
            disabled={disabled}
            className={selectClassName}
            options={range(0, 23).map((h) => [pad(h), pad(h)])}
          />
          <Part
            label={t.date.minute}
            value={minute}
            onChange={setMinute}
            disabled={disabled}
            className={selectClassName}
            options={range(0, 59).map((m) => [pad(m), pad(m)])}
          />
        </div>
      )}
    </div>
  );
}

function Part({
  label,
  value,
  onChange,
  options,
  disabled,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: [value: string, text: string][];
  disabled: boolean;
  className: string;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={disabled}
      data-numerals
      className={`${className} min-w-0 ${value ? "" : "text-muted"}`}
    >
      {/* The placeholder names the part, as the box has no label of its own. */}
      <option value="" disabled>
        {label}
      </option>
      {options.map(([v, text]) => (
        <option key={v} value={v} className="text-ink">
          {text}
        </option>
      ))}
    </select>
  );
}

function parse(value: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2}))?/.exec(value);
  return {
    year: m?.[1] ?? "",
    month: m?.[2] ?? "",
    day: m?.[3] ?? "",
    hour: m?.[4] ?? "",
    minute: m?.[5] ?? "",
  };
}

/**
 * Days in a month. With the month but not yet the year, a leap year is assumed
 * so that 29 February stays choosable; picking the year then trims it.
 */
function daysIn(year: string, month: string): number {
  if (!month) return 31;
  const y = year ? Number(year) : 2000;
  return new Date(Date.UTC(y, Number(month), 0)).getUTCDate();
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}
