"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, UserPlus } from "lucide-react";

export interface CustomerOption {
  id: string;
  code: string;
  name: string;
  phone?: string | null;
  outstandingBalance?: number;
}

/**
 * Autocomplete input for Customer ("A/C"):
 * - Filters existing customers by name/initials/code as the user types.
 * - Allows selecting an existing customer or entering a new name that will be
 *   automatically saved as a customer when the form is submitted.
 */
export function CustomerAutocompleteInput({
  customers,
  selectedCustomerId,
  value,
  onChange,
  placeholder = "Type customer initials or name...",
  entityLabel = "customer",
  className = "",
}: {
  customers: CustomerOption[];
  selectedCustomerId: string;
  value: string;
  onChange: (next: { customerId: string; customerName: string }) => void;
  placeholder?: string;
  entityLabel?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const suggestions = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return customers.slice(0, 10);

    const startsWith: CustomerOption[] = [];
    const initialsMatch: CustomerOption[] = [];
    const contains: CustomerOption[] = [];

    for (const c of customers) {
      const nameLower = c.name.toLowerCase();
      const codeLower = c.code.toLowerCase();
      const initials = nameLower
        .split(/\s+/)
        .map((w) => w[0] || "")
        .join("");

      if (nameLower.startsWith(q) || codeLower.startsWith(q)) {
        startsWith.push(c);
      } else if (initials.startsWith(q)) {
        initialsMatch.push(c);
      } else if (nameLower.includes(q) || codeLower.includes(q)) {
        contains.push(c);
      }
    }
    return [...startsWith, ...initialsMatch, ...contains].slice(0, 10);
  }, [customers, value]);

  const exactMatch = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return null;
    return customers.find((c) => c.name.toLowerCase() === q) ?? null;
  }, [customers, value]);

  const handleSelect = (c: CustomerOption) => {
    onChange({ customerId: c.id, customerName: c.name });
    setOpen(false);
  };

  const handleInputChange = (text: string) => {
    const trimmedLower = text.trim().toLowerCase();
    const matched = customers.find((c) => c.name.toLowerCase() === trimmedLower);
    onChange({
      customerId: matched ? matched.id : "",
      customerName: text,
    });
    setActiveIndex(0);
    setOpen(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open || suggestions.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showNewCustomerHint = value.trim().length > 0 && !selectedCustomerId && !exactMatch;

  return (
    <div ref={containerRef} className="relative w-full">
      <input
        type="text"
        value={value}
        onFocus={() => setOpen(true)}
        onChange={(e) => handleInputChange(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        className={
          className ||
          "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-amber-500 focus:outline-none"
        }
      />

      {showNewCustomerHint && (
        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
          <UserPlus className="h-3 w-3" />
          New {entityLabel} &ldquo;{value.trim()}&rdquo; will be saved automatically
        </div>
      )}

      {open && (suggestions.length > 0 || showNewCustomerHint) && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {suggestions.map((c, idx) => {
            const isSelected = c.id === selectedCustomerId;
            const due = Number(c.outstandingBalance ?? 0);
            const hasDue = due > 0;
            return (
              <button
                key={c.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(c);
                }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-sm ${
                  idx === activeIndex
                    ? hasDue
                      ? "bg-red-100 text-red-950"
                      : "bg-amber-50 text-amber-900"
                    : hasDue
                    ? "bg-red-50/60 hover:bg-red-100/70 text-red-900"
                    : "hover:bg-slate-50 text-slate-800"
                }`}
              >
                <div>
                  <span className={hasDue ? "font-bold text-red-800" : "font-medium"}>
                    {c.name}
                  </span>
                  <span className="ml-2 text-xs text-slate-400">{c.code}</span>
                </div>
                <div className="flex items-center gap-2">
                  {hasDue && (
                    <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                      ₹{due.toLocaleString("en-IN")} Due
                    </span>
                  )}
                  {isSelected && <Check className="h-4 w-4 text-emerald-600" />}
                </div>
              </button>
            );
          })}
          {showNewCustomerHint && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
              }}
              className="flex w-full items-center gap-1.5 border-t border-slate-100 bg-emerald-50/60 px-3 py-2 text-left text-xs font-medium text-emerald-800 hover:bg-emerald-50"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Use &ldquo;{value.trim()}&rdquo; (auto-adds as {entityLabel})
            </button>
          )}
        </div>
      )}
    </div>
  );
}
