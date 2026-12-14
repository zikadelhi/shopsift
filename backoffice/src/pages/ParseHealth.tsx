import { useEffect, useState } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface ParseHealthData {
  day: string;
  store: string;
  success_rate_pct: number;
  avg_duration_ms: number;
  p50_ms: number;
  p90_ms: number;
  p99_ms: number;
}

export default function ParseHealth() {
  const [data, setData] = useState<ParseHealthData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchData = async () => {
      try {
        const adminSecret = import.meta.env.VITE_BACKOFFICE_ADMIN_SECRET;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (adminSecret) {
          headers['x-admin-secret'] = adminSecret;
        }

        const res = await fetch('/functions/v1/dashboard/parse-health', { headers });
        const json = await res.json();
        setData(json.data || []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch data');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  if (loading) {
    return <div className="text-center py-8">Loading...</div>;
  }

  if (error) {
    return (
      <div className="bg-red-50 border border-red-200 text-red-600 px-4 py-3 rounded">
        {error}
      </div>
    );
  }

  const stores = Array.from(new Set(data.map((d) => d.store)));
  const chartData = data.reduce((acc, item) => {
    const existing = acc.find((d) => d.day === item.day);
    if (existing) {
      existing[item.store] = item.success_rate_pct;
    } else {
      acc.push({ day: item.day, [item.store]: item.success_rate_pct });
    }
    return acc;
  }, [] as any[]);

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Parse Health</h1>

      <div className="bg-white shadow rounded-lg p-6 mb-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">
          Parse Success Rate by Store
        </h2>
        <ResponsiveContainer width="100%" height={400}>
          <LineChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="day" />
            <YAxis domain={[0, 100]} />
            <Tooltip />
            <Legend />
            {stores.map((store) => (
              <Line
                key={store}
                type="monotone"
                dataKey={store}
                stroke={`#${Math.floor(Math.random() * 16777215).toString(16)}`}
                name={store}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-white shadow rounded-lg p-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Duration Percentiles</h2>
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Day
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Store
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  P50 (ms)
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  P90 (ms)
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  P99 (ms)
                </th>
              </tr>
            </thead>
            <tbody className="bg-white divide-y divide-gray-200">
              {data.slice(-20).map((row) => (
                <tr key={`${row.day}-${row.store}`}>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.day}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.store}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.p50_ms?.toFixed(0)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.p90_ms?.toFixed(0)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.p99_ms?.toFixed(0)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
