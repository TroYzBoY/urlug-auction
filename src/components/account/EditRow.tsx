"use client";

import { useState } from "react";
import { t } from "@/lib/copy";

/**
 * One fact on the profile, with its form folded away behind "Засах". The form
 * is the same one that used to sit open on the page; this only decides when
 * it is shown, so a bidder reading their details is not looking at six empty
 * password fields.
 */
export function EditRow({
  label,
  value,
  valueClassName = "text-ink",
  editLabel = t.account.edit,
  children,
}: {
  label: string;
  value: React.ReactNode;
  valueClassName?: string;
  /** "Засах", or "Нэмэх" when there is nothing there yet. */
  editLabel?: string;
  /** The form. Leave out for a fact that cannot be changed here. */
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="border-line border-b py-4">
      <div className="flex items-baseline justify-between gap-4">
        <div className="grid min-w-0 flex-1 gap-1 sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-6">
          <span className="eyebrow">{label}</span>
          <span className={`min-w-0 truncate text-sm ${valueClassName}`}>
            {value}
          </span>
        </div>
        {children && (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="eyebrow text-accent hover:text-ink shrink-0 transition-colors"
          >
            {open ? t.account.cancel : editLabel}
          </button>
        )}
      </div>
      {open && children && <div className="mt-5">{children}</div>}
    </div>
  );
}
