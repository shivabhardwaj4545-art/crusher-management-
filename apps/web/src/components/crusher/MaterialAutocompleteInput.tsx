"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { Check, PlusCircle } from "lucide-react";

export interface AutocompleteMaterialOption {
  id: string;
  code: string;
  name: string;
  classification?: string;
  defaultPurchaseRate?: string;
  defaultSellingRate?: string;
  tripPurchaseRate?: string;
  tripSellingRate?: string;
  unit?: { code: string };
}

/**
 * Free-text material input with live suggestions from existing materials.
 * Users can type any custom material/product name directly or pick a suggestion;
 * new names are resolved/saved into Material Master consistently on submit.
 */
export function MaterialAutocompleteInput({
  materials,
  selectedMaterialId,
  value,
  onChange,
  placeholder = "Type material name...",
  className = "",
}: {
  materials: AutocompleteMaterialOption[];
  selectedMaterialId: string;
  value: string;
  onChange: (next: {
    materialId: string;
    materialName: string;
    material?: AutocompleteMaterialOption;
  }) => void;
  placeholder?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const suggestions = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return materials.slice(0, 12);

    const startsWith: AutocompleteMaterialOption[] = [];
    const contains: AutocompleteMaterialOption[] = [];
    for (const m of materials) {
      const n = m.name.toLowerCase();
      const c = m.code.toLowerCase();
      if (n.startsWith(q) || c.startsWith(q)) startsWith.push(m);
      else if (n.includes(q) || c.includes(q)) contains.push(m);
    }
    return [...startsWith, ...contains].slice(0, 12);
  }, [materials, value]);

  const exactMatch = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return null;
    return materials.find((m) => m.name.toLowerCase() === q) ?? null;
  }, [materials, value]);

  const handleSelect = (m: AutocompleteMaterialOption) => {
    onChange({ materialId: m.id, materialName: m.name, material: m });
    setOpen(false);
  };

  const handleInputChange = (text: string) => {
    const matched = materials.find(
      (m) => m.name.toLowerCase() === text.trim().toLowerCase()
    );
    onChange({
      materialId: matched ? matched.id : "",
      materialName: text,
      material: matched,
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
      setActiveIndex(
        (prev) => (prev - 1 + suggestions.length) % suggestions.length
      );
    } else if (e.key === "Enter" && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelect(suggestions[activeIndex]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  const showNewHint =
    value.trim().length > 0 && !selectedMaterialId && !exactMatch;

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
          "w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-xs focus:border-teal-600 focus:outline-none"
        }
      />

      {showNewHint && (
        <div className="mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
          <PlusCircle className="h-3 w-3 shrink-0" />
          New material &ldquo;{value.trim()}&rdquo; will be saved &amp; listed
          across ERP
        </div>
      )}

      {open && (suggestions.length > 0 || showNewHint) && (
        <div className="absolute left-0 right-0 z-30 mt-1 max-h-56 overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg">
          {suggestions.map((m, idx) => {
            const isSelected = m.id === selectedMaterialId;
            return (
              <button
                key={m.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(m);
                }}
                className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs ${
                  idx === activeIndex
                    ? "bg-amber-50 text-amber-950"
                    : "text-slate-800 hover:bg-slate-50"
                }`}
              >
                <div>
                  <span className="font-semibold">{m.name}</span>
                  <span className="ml-1.5 text-[11px] text-slate-400">
                    ({m.unit?.code || "CM"})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {(Number(m.defaultSellingRate || 0) > 0 ||
                    Number(m.tripSellingRate || 0) > 0) && (
                    <span className="font-mono text-[10px] text-slate-500">
                      {[
                        Number(m.defaultSellingRate || 0) > 0
                          ? `₹${m.defaultSellingRate}/CM`
                          : null,
                        Number(m.tripSellingRate || 0) > 0
                          ? `₹${m.tripSellingRate}/TRIP`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  )}
                  {isSelected && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                </div>
              </button>
            );
          })}
          {showNewHint && (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                setOpen(false);
              }}
              className="flex w-full items-center gap-1.5 border-t border-slate-100 bg-emerald-50/70 px-3 py-2 text-left text-xs font-medium text-emerald-800 hover:bg-emerald-50"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              Use &ldquo;{value.trim()}&rdquo; (auto-adds consistently)
            </button>
          )}
        </div>
      )}
    </div>
  );
}
