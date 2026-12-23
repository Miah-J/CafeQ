"use client";

import { useState } from "react";

/** A button that asks once more before it does something that can't be undone. */
export default function ConfirmButton({
  children,
  question,
  label,
  quiet,
  disabled,
  onConfirm,
}: {
  children: string;
  question: string;
  /** Says what the button acts on, where the text alone doesn't. */
  label?: string;
  /** For a button on the white page, not on a pale panel. */
  quiet?: boolean;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  return (
    <button
      type="button"
      className={asking ? "go small" : `go small ${quiet ? "quiet" : "alt"}`}
      disabled={disabled}
      aria-label={label && `${asking ? question : children} ${label}`}
      onBlur={() => setAsking(false)}
      onClick={() => {
        setAsking(!asking);
        if (asking) onConfirm();
      }}
    >
      {asking ? question : children}
    </button>
  );
}
