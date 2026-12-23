import type { CSSProperties } from "react";

/** Rough widths in em, enough to make every code fill the same space. */
function widthOf(code: string): number {
  return [...code].reduce((sum, letter) => {
    if (/[MW]/.test(letter)) return sum + 0.92;
    if (/[IJ1]/.test(letter)) return sum + 0.48;
    return sum + 0.7;
  }, 0);
}

/** A collection code, as large as its container allows. */
export default function CollectionCode({ code, max }: { code: string; max?: string }) {
  const style = { "--code-width": widthOf(code), "--code-max": max } as CSSProperties;
  return (
    <strong className="code" style={style}>
      {/* Read out letter by letter */}
      <span aria-hidden="true">{code}</span>
      <span className="sr-only">{[...code].join(" ")}</span>
    </strong>
  );
}
