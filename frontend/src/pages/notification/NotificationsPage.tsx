import { useEffect, useState } from 'react';
import { Alert, Button, Card, Spinner } from '../../components/atoms';
import { useAuth } from '../../context/AuthContext';
import { notificationApi } from '../../services/api';
import type { LmsNotification } from '../../services/api';

export default function NotificationsPage() {
  const { user } = useAuth();
  const recipientId = user ? String(user.id) : '';
  const [notifications, setNotifications] = useState<LmsNotification[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [markingId, setMarkingId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!recipientId) return;
    let active = true;
    notificationApi
      .list(recipientId)
      .then((items) => {
        if (active) setNotifications(items);
      })
      .catch(() => {
        if (active) setLoadError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [recipientId, attempt]);

  async function markAsRead(notificationId: string) {
    setActionError(false);
    setMarkingId(notificationId);
    try {
      const updated = await notificationApi.markRead(notificationId, recipientId);
      setNotifications((current) =>
        current.map((item) => (item.id === notificationId ? updated : item)),
      );
    } catch {
      setActionError(true);
    } finally {
      setMarkingId(null);
    }
  }

  if (!recipientId) return null;

  const unreadCount = notifications.filter((item) => !item.read).length;

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold text-gray-900">Notifications</h1>
        <p className="text-gray-600">View and manage your LMS notifications.</p>
      </header>

      {!loading && !loadError && (
        <section aria-label="Notification summary" className="grid gap-4 sm:grid-cols-2">
          <Card>
            <p className="text-sm text-gray-600">Total notifications</p>
            <p className="mt-2 text-2xl font-semibold text-gray-900">{notifications.length}</p>
          </Card>
          <Card>
            <p className="text-sm text-gray-600">Unread notifications</p>
            <p className="mt-2 text-2xl font-semibold text-gray-900">{unreadCount}</p>
          </Card>
        </section>
      )}

      {loadError ? (
        <div className="space-y-3">
          <Alert variant="error">Could not load notifications. Check your backend connection.</Alert>
          <Button
            variant="secondary"
            onClick={() => {
              setLoadError(false);
              setLoading(true);
              setAttempt((current) => current + 1);
            }}
          >
            Retry
          </Button>
        </div>
      ) : loading ? (
        <Card>
          <Spinner label="Loading notifications..." />
        </Card>
      ) : (
        <>
          {actionError && (
            <Alert variant="error">Could not mark notification as read.</Alert>
          )}
          <Card title="Your notifications">
            {notifications.length === 0 ? (
              <p className="text-gray-600">No notifications yet.</p>
            ) : (
              <ul className="divide-y divide-gray-200">
                {notifications.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-4 py-4 first:pt-0 last:pb-0"
                  >
                    <div className="space-y-1">
                      <p className="font-medium text-gray-900">{item.type}</p>
                      <p className="text-gray-700">{item.message}</p>
                      <time dateTime={item.createdAt} className="text-sm text-gray-500">
                        {new Date(item.createdAt).toLocaleString()}
                      </time>
                    </div>
                    {item.read ? (
                      <span className="text-sm font-medium text-green-700">Read</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={markingId !== null}
                        onClick={() => markAsRead(item.id)}
                      >
                        {markingId === item.id ? 'Marking...' : 'Mark as read'}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
