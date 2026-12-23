"use client";

import Field from "@/components/Field";
import Sheet from "@/components/Sheet";

export interface Filter {
  sort: "menu" | "cheapest" | "dearest" | "name";
  /** Prices as typed. Empty means no limit. */
  min: string;
  max: string;
}

export const NO_FILTER: Filter = { sort: "menu", min: "", max: "" };

const SORTS: Array<[Filter["sort"], string]> = [
  ["menu", "Menu order"],
  ["cheapest", "Cheapest first"],
  ["dearest", "Dearest first"],
  ["name", "A to Z"],
];

export default function FilterSheet({
  filter,
  onChange,
  onClose,
}: {
  filter: Filter;
  onChange: (filter: Filter) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Sort and price" onClose={onClose}>
      <section className="box">
        <h3 id="sort-title">Sort by</h3>
        <div className="chips" role="group" aria-labelledby="sort-title">
          {SORTS.map(([sort, label]) => (
            <button
              key={sort}
              type="button"
              className="chip bg-white"
              aria-pressed={filter.sort === sort}
              onClick={() => onChange({ ...filter, sort })}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      <section className="box">
        <h3>Price in KES</h3>
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="From"
            type="number"
            inputMode="numeric"
            min={0}
            value={filter.min}
            onChange={(min) => onChange({ ...filter, min })}
          />
          <Field
            label="To"
            type="number"
            inputMode="numeric"
            min={0}
            value={filter.max}
            onChange={(max) => onChange({ ...filter, max })}
          />
        </div>
      </section>
      <div className="grid gap-2 px-3">
        <button type="button" className="go wide" onClick={onClose}>
          Show the dishes
        </button>
        <button type="button" className="go quiet wide" onClick={() => onChange(NO_FILTER)}>
          Clear
        </button>
      </div>
    </Sheet>
  );
}
