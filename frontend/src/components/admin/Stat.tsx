import styles from "@/app/admin/admin.module.css";

export default function Stat({
  label,
  value,
  note,
}: {
  label: string;
  /** Undefined while it loads. */
  value?: string | number;
  note: string;
}) {
  return (
    <li className={`box ${styles.stat}`}>
      {label}
      <b>{value ?? "..."}</b>
      <span className="hint">{note}</span>
    </li>
  );
}
