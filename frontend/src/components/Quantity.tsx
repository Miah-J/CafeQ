"use client";

import { useRef } from "react";
import { Minus, Plus } from "./Icons";

/** Plus and minus buttons. At zero only the plus is shown. */
export default function Quantity({
  name,
  value,
  max,
  onChange,
}: {
  name: string;
  value: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const add = useRef<HTMLButtonElement>(null);
  return (
    <div className="qty">
      {value > 0 && (
        <>
          <button
            type="button"
            aria-label={`Remove one ${name}`}
            onClick={() => {
              // The button disappears at zero, so focus moves to its neighbour.
              if (value === 1) add.current?.focus();
              onChange(value - 1);
            }}
          >
            <Minus />
          </button>
          <output aria-label={`${value} ${name} in the order`}>{value}</output>
        </>
      )}
      <button
        ref={add}
        type="button"
        disabled={value >= max}
        aria-label={`Add ${name}`}
        onClick={() => onChange(value + 1)}
      >
        <Plus />
      </button>
    </div>
  );
}
