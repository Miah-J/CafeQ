import styles from "./charts.module.css";

export interface Slice {
  name: string;
  value: number;
}

/** Bars with their name and value written above them. */
export default function BarList({
  rows,
  share,
  format = String,
}: {
  rows: Slice[];
  /** Adds each row's part of the whole. */
  share?: boolean;
  format?: (value: number) => string;
}) {
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const longest = share ? total : Math.max(...rows.map((row) => row.value));
  return (
    <ul className="grid gap-3">
      {rows.map((row) => (
        <li key={row.name}>
          <span className="flex justify-between gap-4">
            <span>{row.name}</span>
            <b>
              {format(row.value)}
              {share && total > 0 && `, ${Math.round((row.value / total) * 100)}%`}
            </b>
          </span>
          <span className={styles.track}>
            <span style={{ width: `${longest > 0 ? (row.value / longest) * 100 : 0}%` }} />
          </span>
        </li>
      ))}
    </ul>
  );
}
