"use client";

import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { DashboardResponse } from "@/lib/types";

const AXIS_STYLE = { fontSize: 11, fill: "#64748b" };
const GRID_STROKE = "#e2e8f0";

function shortDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short" });
}

function shortMonth(value: string) {
  const date = new Date(`${value}-01T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { month: "short", year: "2-digit" });
}

export function DailyCallsChart({ data }: { data: DashboardResponse["stats"]["daily_calls"] }) {
  const chartData = data.map((row) => ({ ...row, label: shortDay(row.day) }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <AreaChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="callsFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#6366f1" stopOpacity={0.28} />
            <stop offset="95%" stopColor="#6366f1" stopOpacity={0.02} />
          </linearGradient>
          <linearGradient id="answeredFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#10b981" stopOpacity={0.2} />
            <stop offset="95%" stopColor="#10b981" stopOpacity={0.02} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Area
          type="monotone"
          dataKey="calls"
          name="Calls"
          stroke="#6366f1"
          strokeWidth={2}
          fill="url(#callsFill)"
        />
        <Area
          type="monotone"
          dataKey="answered"
          name="Answered"
          stroke="#10b981"
          strokeWidth={2}
          fill="url(#answeredFill)"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function MonthlyCallsChart({ data }: { data: DashboardResponse["stats"]["monthly_calls"] }) {
  const chartData = data.map((row) => ({ ...row, label: shortMonth(row.month) }));
  return (
    <ResponsiveContainer width="100%" height={260}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar dataKey="calls" name="Total calls" fill="#818cf8" radius={[4, 4, 0, 0]} />
        <Bar dataKey="answered" name="Answered" fill="#34d399" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SmsActivityChart({ data }: { data: DashboardResponse["stats"]["sms_activity"] }) {
  const chartData = data.map((row) => ({ ...row, label: shortDay(row.day) }));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <BarChart data={chartData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip />
        <Bar dataKey="commands" name="SMS commands" fill="#6366f1" radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SpendingChart({
  data,
  currency,
}: {
  data: DashboardResponse["stats"]["monthly_spending"];
  currency: string;
}) {
  const chartData = data.map((row) => ({
    ...row,
    label: shortMonth(row.month),
    spending: Number(row.spending ?? 0),
  }));
  return (
    <ResponsiveContainer width="100%" height={230}>
      <LineChart data={chartData} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis dataKey="label" tick={AXIS_STYLE} tickLine={false} axisLine={false} />
        <YAxis tick={AXIS_STYLE} tickLine={false} axisLine={false} />
        <Tooltip formatter={(value: number) => [`${value.toFixed(2)} ${currency}`, "Spending"]} />
        <Line
          type="monotone"
          dataKey="spending"
          stroke="#f59e0b"
          strokeWidth={2.5}
          dot={{ r: 3, strokeWidth: 2 }}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

export function SuccessRateChart({
  answered,
  failed,
  other,
}: {
  answered: number;
  failed: number;
  other: number;
}) {
  const total = answered + failed + other;
  const data = [
    { name: "Answered", value: answered, color: "#10b981" },
    { name: "Failed / No answer", value: failed, color: "#f43f5e" },
    { name: "In progress / Other", value: other, color: "#cbd5e1" },
  ];
  const rate = total > 0 ? Math.round((answered / total) * 100) : 0;

  return (
    <div className="relative">
      <ResponsiveContainer width="100%" height={230}>
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="name"
            innerRadius={68}
            outerRadius={92}
            paddingAngle={3}
            stroke="none"
          >
            {data.map((entry) => (
              <Cell key={entry.name} fill={entry.color} />
            ))}
          </Pie>
          <Tooltip />
          <Legend wrapperStyle={{ fontSize: 12 }} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-x-0 top-[74px] text-center">
        <p className="text-2xl font-semibold text-slate-900">{rate}%</p>
        <p className="text-[11px] text-muted-foreground">success</p>
      </div>
    </div>
  );
}
