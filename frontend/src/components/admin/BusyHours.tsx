import styles from "./charts.module.css";

export interface HourCount {
  /** 0 is Sunday. */
  dayOfWeek: number;
  hour: number;
  orderCount: number;
}

const DAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [0, "Sun"],
] as const;

/** Orders by weekday and hour. The darker the cell, the busier it was. */
export default function BusyHours({ counts }: { counts: HourCount[] }) {
  const hours = counts.map((count) => count.hour);
  const first = Math.min(...hours);
  const rows = Array.from({ length: Math.max(...hours) - first + 1 }, (_, index) => first + index);
  const most = Math.max(...counts.map((count) => count.orderCount));

  return (
    <table className={styles.hours}>
      <thead>
        <tr>
          <th scope="col">
            <span className="sr-only">Hour</span>
          </th>
          {DAYS.map(([day, name]) => (
            <th key={day} scope="col">
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((hour) => (
          <tr key={hour}>
            <th scope="row">{hour}:00</th>
            {DAYS.map(([day]) => {
              const count =
                counts.find((item) => item.dayOfWeek === day && item.hour === hour)?.orderCount ?? 0;
              return (
                <td key={day} data-level={Math.ceil((count / most) * 4)}>
                  {count || <span className="sr-only">0</span>}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
