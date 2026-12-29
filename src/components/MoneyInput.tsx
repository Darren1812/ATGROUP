"use client";

import React, { useEffect, useState } from "react";

interface MoneyInputProps {
  value: number | null | undefined;
  onChange: (value: number | null) => void;
  className?: string;
}

const formatMoney = (value: number | null | undefined) => {
  if (value == null || !Number.isFinite(value)) return "";
  return new Intl.NumberFormat("en-MY", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
};

const parseMoney = (value: string): number | null => {
  const normalized = value.replace(/,/g, "").trim();
  if (!normalized || normalized === "-" || normalized === "." || normalized === "-.") return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
};

export default function MoneyInput({ value, onChange, className }: MoneyInputProps) {
  const [draft, setDraft] = useState(() => formatMoney(value));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatMoney(value));
  }, [focused, value]);

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      className={className}
      onFocus={() => setFocused(true)}
      onChange={(event) => {
        const next = event.target.value;
        setDraft(next);
        onChange(parseMoney(next));
      }}
      onBlur={() => {
        const parsed = parseMoney(draft);
        setFocused(false);
        setDraft(formatMoney(parsed));
        onChange(parsed);
      }}
    />
  );
}
