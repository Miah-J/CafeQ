"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import styles from "./charts.module.css";

const INK = "#0e2350";
const GRID = "#c3d9ee";
/** Told apart by colour-blind readers too. */
const COLORS = ["#1f5fd0", "#db2c12"];

const compact = new Intl.NumberFormat("en-GB", { notation: "compact" });

export interface Series<Row> {
  key: keyof Row & string;
  name: string;
}

export interface Span {
  from: string;
  to: string;
  color: string;
}

/** Columns over time, with the same numbers in a table below. */
export default function Columns<Row extends object>({
  rows,
  x,
  label,
  series,
  spans = [],
  format = String,
}: {
  rows: Row[];
  x: keyof Row & string;
  label: (value: string) => string;
  series: Array<Series<Row>>;
  /** Shaded stretches behind the columns. */
  spans?: Span[];
  format?: (value: number) => string;
}) {
  return (
    <>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: -8 }} barGap={2}>
          <CartesianGrid vertical={false} stroke={GRID} />
          {spans.map((span, index) => (
            <ReferenceArea key={index} x1={span.from} x2={span.to} fill={span.color} fillOpacity={1} />
          ))}
          <XAxis dataKey={x as string} tickFormatter={label} tick={{ fill: INK, fontSize: 14 }} stroke={GRID} />
          <YAxis
            allowDecimals={false}
            tickFormatter={(value: number) => compact.format(value)}
            tick={{ fill: INK, fontSize: 14 }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            cursor={{ fill: "#0e2350", fillOpacity: 0.07 }}
            contentStyle={{ border: 0, borderRadius: 14, color: INK }}
            itemStyle={{ color: INK }}
            labelFormatter={(value) => label(String(value))}
            formatter={(value) => format(Number(value))}
          />
          {series.length > 1 && (
            <Legend formatter={(name: string) => <span style={{ color: INK }}>{name}</span>} />
          )}
          {series.map(({ key, name }, index) => (
            <Bar
              key={key}
              dataKey={key as string}
              name={name}
              fill={COLORS[index]}
              // Left to itself, the library spreads a few bars far apart.
              barSize={rows.length <= 6 ? 24 : undefined}
              maxBarSize={24}
              radius={[4, 4, 0, 0]}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
      <details className={styles.numbers}>
        <summary>Show the numbers</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">Date</th>
              {series.map(({ key, name }) => (
                <th key={key} scope="col">
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={String(row[x])}>
                <th scope="row">{label(String(row[x]))}</th>
                {series.map(({ key }) => (
                  <td key={key}>{format(Number(row[key]))}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
