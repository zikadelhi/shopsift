import { useEffect, useState } from 'react';

interface Config {
  amazonChangesDetected: boolean;
  maintenanceMode: boolean;
  noticeMessage: string;
  version: string;
}

export default function Settings() {
  const [config, setConfig] = useState<Config | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const adminSecret = import.meta.env.VITE_BACKOFFICE_ADMIN_SECRET;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (adminSecret) {
          headers['x-admin-secret'] = adminSecret;
        }

        const res = await fetch('/functions/v1/dashboard/config', { headers });
        const json = await res.json();
        setConfig(json.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to fetch config');
      } finally {
        setLoading(false);
      }
    };

    fetchConfig();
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

  return (
    <div>
      <h1 className="text-2xl font-semibold text-gray-900 mb-6">Settings</h1>

      <div className="bg-white shadow rounded-lg p-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Dashboard Configuration</h2>

        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700">Version</label>
            <p className="mt-1 text-sm text-gray-900">{config?.version || 'N/A'}</p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">
              Amazon Changes Detected
            </label>
            <p className="mt-1 text-sm text-gray-900">
              {config?.amazonChangesDetected ? 'Yes' : 'No'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">
              Maintenance Mode
            </label>
            <p className="mt-1 text-sm text-gray-900">
              {config?.maintenanceMode ? 'Enabled' : 'Disabled'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">
              Notice Message
            </label>
            <p className="mt-1 text-sm text-gray-900">
              {config?.noticeMessage || 'None'}
            </p>
          </div>
        </div>
      </div>

      <div className="mt-8 bg-white shadow rounded-lg p-6">
        <h2 className="text-lg font-medium text-gray-900 mb-4">Environment</h2>
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700">
              Supabase URL
            </label>
            <p className="mt-1 text-sm text-gray-900 font-mono">
              {import.meta.env.VITE_SUPABASE_URL || 'Not configured'}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700">
              Admin Auth
            </label>
            <p className="mt-1 text-sm text-gray-900">
              {import.meta.env.VITE_BACKOFFICE_ADMIN_SECRET
                ? 'Enabled (x-admin-secret)'
                : 'Disabled (no auth)'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
