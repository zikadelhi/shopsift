import { useEffect, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface StoreStatsData {
  day: string;
  store: string;
  unique_install_ids: number;
  total_events: number;
  panel_opens: number;
  search_views: number;
}

export default function StoreStats() {
  const [data, setData] = useState<StoreStatsData[]>([]);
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

        const res = await fetch('/functions/v1/dashboard/store-stats', { headers });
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

  const chartData = data.slice(-30).map((item) => ({
    day: item.day,
    ...Object.fromEntries(
      ['amazon.co.uk', 'amazon.com', 'amazon.de'].map((store) => [
        store,
        data
          .filter((d) => d.day === item.day && d.store === store)
          .reduce((sum, d) => sum + (d.unique_install_ids || 0), 0),
      ]),
    ),
  }));

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Store Statistics</h1>

      <div className="bg-white shadow rounded-lg p-6 mb-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Daily Active Users</h2>
        <ResponsiveContainer width="100%" height={400}>
          <BarChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="day" />
            <YAxis />
            <Tooltip />
            <Legend />
            {['amazon.co.uk', 'amazon.com', 'amazon.de'].map((store) => (
              <Bar
                key={store}
                dataKey={store}
                fill={`#${Math.floor(Math.random() * 16777215).toString(16)}`}
                name={store}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="bg-white shadow rounded-lg p-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Search Volume</h2>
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
                  DAU
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Panel Opens
                </th>
                <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase">
                  Searches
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
                    {row.unique_install_ids}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.panel_opens}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-900">
                    {row.search_views}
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
