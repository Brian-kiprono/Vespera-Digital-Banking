import React, { useEffect, useState } from 'react';
import { CheckCheck, MailCheck } from 'lucide-react';
import { apiRequest } from '../../lib/api.ts';
import { formatDateTime } from '../../lib/utils.ts';
import type { NotificationItem, NotificationPreferences } from '../../types/banking.ts';
import { AlertBanner, Button, EmptyState, Surface } from '../../components/ui/Primitives.tsx';

export function NotificationsPage({
  notifications,
  preferences,
  onRefresh,
}: {
  notifications: NotificationItem[];
  preferences: NotificationPreferences | null;
  onRefresh: () => Promise<void>;
}) {
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const [prefs, setPrefs] = useState({
    transferAlerts: Boolean(preferences?.transfer_alerts ?? 1),
    securityAlerts: Boolean(preferences?.security_alerts ?? 1),
    statementAlerts: Boolean(preferences?.statement_alerts ?? 1),
    emailDigest: Boolean(preferences?.email_digest ?? 0),
  });

  useEffect(() => {
    if (preferences) {
      setPrefs({
        transferAlerts: Boolean(preferences.transfer_alerts),
        securityAlerts: Boolean(preferences.security_alerts),
        statementAlerts: Boolean(preferences.statement_alerts),
        emailDigest: Boolean(preferences.email_digest),
      });
    }
  }, [preferences]);

  const markRead = async (id: string) => {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    await onRefresh();
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    setFeedback('All notifications marked as read.');
    await onRefresh();
  };

  const savePreferences = async () => {
    setSavingPrefs(true);
    setFeedback(null);
    try {
      await apiRequest('/api/notifications/preferences', {
        method: 'PUT',
        body: prefs,
      });
      setFeedback('Notification preferences updated.');
      await onRefresh();
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
            Notifications Center
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            In-app alerts are active. External email delivery remains inactive until an SMTP/email provider is configured.
          </p>
        </div>

        <Button
          variant="secondary"
          size="sm"
          onClick={() => void markAllRead()}
          disabled={notifications.every((n) => n.is_read === 1)}
        >
          <CheckCheck className="w-4 h-4" />
          <span>Mark All Read</span>
        </Button>
      </div>

      {feedback && <AlertBanner type="success" message={feedback} />}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Surface className="lg:col-span-8 overflow-hidden">
          {notifications.length === 0 ? (
            <EmptyState
              title="No notifications yet"
              description="Security events, simulated transfers, and account updates appear here."
            />
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {notifications.map((n) => {
                const unread = n.is_read === 0;
                return (
                  <div
                    key={n.id}
                    className={`p-5 flex items-start justify-between gap-4 ${
                      unread ? 'bg-indigo-50/40 dark:bg-indigo-500/5' : ''
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-medium text-indigo-600 dark:text-indigo-400">
                          {n.category}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDateTime(n.created_at)}</span>
                        {unread && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-semibold text-slate-900 dark:text-slate-100">
                              Unread
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {n.title}
                      </p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {n.message}
                      </p>
                    </div>
                    {unread && (
                      <Button variant="ghost" size="sm" onClick={() => void markRead(n.id)}>
                        <MailCheck className="w-3.5 h-3.5" />
                        <span>Read</span>
                      </Button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Surface>

        <Surface className="lg:col-span-4 p-6 h-fit space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Delivery Preferences
          </h3>
          <div className="space-y-3 text-xs">
            {(
              [
                { key: 'transferAlerts', label: 'Transfer & settlement alerts' },
                { key: 'securityAlerts', label: 'Sign-in & security alerts' },
                { key: 'statementAlerts', label: 'Statement availability alerts' },
                { key: 'emailDigest', label: 'Email digest (requires SMTP config)' },
              ] as const
            ).map((item) => (
              <label key={item.key} className="flex items-center justify-between gap-3 cursor-pointer">
                <span className="text-slate-700 dark:text-slate-300">{item.label}</span>
                <input
                  type="checkbox"
                  checked={prefs[item.key]}
                  onChange={(e) => setPrefs((p) => ({ ...p, [item.key]: e.target.checked }))}
                  className="rounded border-slate-300 dark:border-slate-700"
                />
              </label>
            ))}
          </div>
          <Button
            variant="secondary"
            size="sm"
            className="w-full"
            disabled={savingPrefs}
            onClick={() => void savePreferences()}
          >
            {savingPrefs ? 'Saving...' : 'Save Preferences'}
          </Button>
        </Surface>
      </div>
    </div>
  );
}
