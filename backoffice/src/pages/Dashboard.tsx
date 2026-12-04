import { useEffect, useState } from 'react';
import { Activity, Users, Search, Bell } from 'lucide-react';

interface DashboardData {
  parseHealth: { store: string; success_rate_pct: number; avg_duration_ms: number }[];
  storeStats: { store: string; unique_install_ids: number; panel_opens: number; search_views: number }[];
  alerts: { active: any[]; recent: any[] };
}

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null);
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

        const [parseHealthRes, storeStatsRes, alertsRes] = await Promise.all([
          fetch('/functions/v1/dashboard/parse-health', { headers }),
          fetch('/functions/v1/dashboard/store-stats', { headers }),
          fetch('/functions/v1/dashboard/alerts', { headers }),
        ]);

        const parseHealth = await parseHealthRes.json();
        const storeStats = await storeStatsRes.json();
        const alerts = await alertsRes.json();

        setData({
          parseHealth: parseHealth.data || [],
          storeStats: storeStats.data || [],
          alerts: alerts.data || { active: [], recent: [] },
        });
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

  const activeAlerts = data?.alerts.active.length || 0;
  const totalStores = new Set(data?.storeStats.map((s) => s.store) || []).size;
  const avgSuccessRate =
    data && data.parseHealth.length > 0
      ? (data.parseHealth.reduce((sum, p) => sum + p.success_rate_pct, 0) /
          data.parseHealth.length).toFixed(1)
      : 'N/A';

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Dashboard</h1>

      <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-white overflow-hidden shadow rounded-lg">
          <div className="p-5">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <Activity className="h-6 w-6 text-gray-400" />
              </div>
              <div className="ml-5 w-0 flex-1">
                <dl>
                  <dt className="text-sm font-medium text-gray-500 truncate">
                    Avg Parse Success
                  </dt>
                  <dd className="text-lg font-medium text-gray-900">{avgSuccessRate}%</dd>
                </dl>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white overflow-hidden shadow rounded-lg">
          <div className="p-5">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <Users className="h-6 w-6 text-gray-400" />
              </div>
              <div className="ml-5 w-0 flex-1">
                <dl>
                  <dt className="text-sm font-medium text-gray-500 truncate">
                    Active Stores
                  </dt>
                  <dd className="text-lg font-medium text-gray-900">{totalStores}</dd>
                </dl>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white overflow-hidden shadow rounded-lg">
          <div className="p-5">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <Search className="h-6 w-6 text-gray-400" />
              </div>
              <div className="ml-5 w-0 flex-1">
                <dl>
                  <dt className="text-sm font-medium text-gray-500 truncate">
                    Total Searches
                  </dt>
                  <dd className="text-lg font-medium text-gray-900">
                    {data?.storeStats.reduce(
                      (sum, s) => sum + (s.search_views || 0),
                      0,
                    ) || 0}
                  </dd>
                </dl>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-white overflow-hidden shadow rounded-lg">
          <div className="p-5">
            <div className="flex items-center">
              <div className="flex-shrink-0">
                <Bell className="h-6 w-6 text-gray-400" />
              </div>
              <div className="ml-5 w-0 flex-1">
                <dl>
                  <dt className="text-sm font-medium text-gray-500 truncate">
                    Active Alerts
                  </dt>
                  <dd className="text-lg font-medium text-gray-900">{activeAlerts}</dd>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-8">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Recent Alerts</h2>
        <div className="bg-white shadow overflow-hidden sm:rounded-md">
          <ul className="divide-y divide-gray-200">
            {data?.alerts.recent.slice(0, 5).map((alert) => (
              <li key={alert.id}>
                <div className="px-4 py-4">
                  <div className="text-sm font-medium text-gray-900">{alert.message}</div>
                  <div className="text-sm text-gray-500">
                    {alert.severity} • {alert.store || 'Global'} •{' '}
                    {new Date(alert.created_at).toLocaleDateString()}
                  </div>
                </div>
              </li>
            ))}
            {(!data?.alerts.recent || data.alerts.recent.length === 0) && (
              <li className="px-4 py-4 text-sm text-gray-500">No recent alerts</li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
