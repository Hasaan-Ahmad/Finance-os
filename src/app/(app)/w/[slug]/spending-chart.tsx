"use client";
// Chart values are display copies only (Recharts needs numbers); never used for computation.
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const COLORS = ["#1f5c4a", "#23518c", "#8a5a00", "#a4282b", "#5f6672"];

export function SpendingChart({
  months,
  series,
}: {
  months: string[];
  series: { currency: string; points: { month: string; value: string | null }[] }[];
}) {
  const data = months.map((month) => {
    const row: Record<string, string | number | null> = { month };
    for (const s of series) {
      const point = s.points.find((p) => p.month === month);
      row[s.currency] = point?.value === null || point?.value === undefined ? null : Number(point.value);
    }
    return row;
  });
  return (
    <div>
      <div className="h-64" role="img" aria-label="Bar chart of net monthly spending per currency">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e4e6ea" vertical={false} />
            <XAxis dataKey="month" tick={{ fontSize: 11, fill: "#5f6672" }} />
            <YAxis tick={{ fontSize: 11, fill: "#5f6672" }} width={70} />
            <Tooltip />
            {series.length > 1 ? <Legend /> : null}
            {series.map((s, i) => (
              <Bar key={s.currency} dataKey={s.currency} fill={COLORS[i % COLORS.length]} radius={[3, 3, 0, 0]} isAnimationActive={false} />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-muted">Show as table</summary>
        <table className="mt-2 w-full text-xs">
          <thead>
            <tr>
              <th className="text-left font-medium">Month</th>
              {series.map((s) => (
                <th key={s.currency} className="text-right font-medium">
                  {s.currency}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {months.map((month) => (
              <tr key={month}>
                <td>{month}</td>
                {series.map((s) => (
                  <td key={s.currency} className="tabular text-right">
                    {s.points.find((p) => p.month === month)?.value ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
