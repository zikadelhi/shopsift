import { useEffect, useState } from 'react';
import { Bell, Check, AlertTriangle, Info } from 'lucide-react';

interface Alert {
  id: string;
  severity: 'info' | 'warning' | 'critical';
  store: string | null;
  alert_type: string;
  message: string;
  details: Record<string, unknown>;
  active: boolean;
  acknowledged: boolean;
  acknowledged_at: string | null;
  created_at: string;
}

export default function Alerts() {
  const [alerts, setAlerts] = useState<{ active: Alert[]; recent: Alert[] }>({
    active: [],
    recent: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acknowledging, setAcknowledizing] = useState<string | null>(null);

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

        const res = await fetch('/functions/v1/dashboard/alerts', { headers });
        const json = await res.json();
        setAlerts(json.data || { active: [], recent: [] });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch data');
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, []);

  const handleAcknowledge = async (alertId: string) => {
    setAcknowledizing(alertId);
    try {
      const adminSecret = import.meta.env.VITE_BACKOFFICE_ADMIN_SECRET;
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(adminSecret && { 'x-admin-secret': adminSecret }),
      };

      await fetch('/functions/v1/dashboard/alerts/ack', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          alertId,
          acknowledgedBy: 'admin',
        }),
      });

      setAlerts((prev) => ({
        ...prev,
        active: prev.active.filter((a) => a.id !== alertId),
        recent: prev.recent.map((a) =>
          a.id === alertId ? { ...a, acknowledged: true, acknowledged_at: new Date().toISOString() } : a,
        ),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to acknowledge alert');
    } finally {
      setAcknowledizing(null);
    }
  };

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

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'critical':
        return 'bg-red-100 text-red-800';
      case 'warning':
        return 'bg-yellow-100 text-yellow-800';
      case 'info':
        return 'bg-blue-100 text-blue-800';
      default:
        return 'bg-gray-100 text-gray-800';
    }
  };

  const getSeverityIcon = (severity: string) => {
    switch (severity) {
      case 'critical':
        return <AlertTriangle className="w-4 h-4" />;
      case 'warning':
        return <Bell className="w-4 h-4" />;
      case 'info':
        return <Info className="w-4 h-4" />;
      default:
        return <Bell className="w-4 h-4" />;
    }
  };

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Alerts</h1>

      <div className="mb-8">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Active Alerts</h2>
        <div className="bg-white shadow overflow-hidden sm:rounded-md">
          <ul className="divide-y divide-gray-200">
            {alerts.active.map((alert) => (
              <li key={alert.id} className="px-4 py-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center flex-1">
                    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getSeverityColor(alert.severity)}`}>
                      {getSeverityIcon(alert.severity)}
                      <span className="ml-1">{alert.severity}</span>
                    </span>
                    <span className="ml-3 text-sm text-gray-900">{alert.message}</span>
                    {alert.store && (
                      <span className="ml-2 text-xs text-gray-500">• {alert.store}</span>
                    )}
                  </div>
                  <button
                    onClick={() => handleAcknowledge(alert.id)}
                    disabled={acknowledging === alert.id}
                    className="ml-4 inline-flex items-center px-3 py-1 border border-transparent text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50"
                  >
                    <Check className="w-4 h-4 mr-1" />
                    {acknowledging === alert.id ? 'Acknowledging...' : 'Acknowledge'}
                  </button>
                </div>
              </li>
            ))}
            {alerts.active.length === 0 && (
              <li className="px-4 py-4 text-sm text-gray-500">No active alerts</li>
            )}
          </ul>
        </div>
      </div>

      <div>
        <h2 className="text-lg font-medium text-gray-900 mb-4">Recent Alerts</h2>
        <div className="bg-white shadow overflow-hidden sm:rounded-md">
          <ul className="divide-y divide-gray-200">
            {alerts.recent.map((alert) => (
              <li key={alert.id} className="px-4 py-4">
                <div className="flex items-center">
                  <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${getSeverityColor(alert.severity)}`}>
                    {getSeverityIcon(alert.severity)}
                    <span className="ml-1">{alert.severity}</span>
                  </span>
                  <span className="ml-3 text-sm text-gray-900">{alert.message}</span>
                  {alert.store && (
                    <span className="ml-2 text-xs text-gray-500">• {alert.store}</span>
                  )}
                  <span className="ml-2 text-xs text-gray-400">
                    {new Date(alert.created_at).toLocaleDateString()}
                  </span>
                  {alert.acknowledged && (
                    <span className="ml-2 text-xs text-gray-500">• Acknowledged</span>
                  )}
                </div>
              </li>
            ))}
            {alerts.recent.length === 0 && (
              <li className="px-4 py-4 text-sm text-gray-500">No recent alerts</li>
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
