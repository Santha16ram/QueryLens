import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const NotificationContext = createContext(null);
let nextNotificationId = 0;

export function NotificationProvider({ children }) {
  const [notifications, setNotifications] = useState([]);
  const dismiss = useCallback((id) => {
    setNotifications((current) => current.filter((notification) => notification.id !== id));
  }, []);
  const notify = useCallback(
    (message, type = 'success') => {
      const id = ++nextNotificationId;
      setNotifications((current) => [...current, { id, message, type }]);
      window.setTimeout(() => dismiss(id), 5000);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ notify }), [notify]);

  return (
    <NotificationContext.Provider value={value}>
      {children}
      <div
        aria-live="polite"
        className="fixed bottom-4 right-4 z-[80] flex w-[min(92vw,24rem)] flex-col gap-2"
      >
        {notifications.map(({ id, message, type }) => (
          <div
            key={id}
            className={`flex items-start justify-between gap-4 rounded-lg border px-4 py-3 text-sm shadow-xl ${
              type === 'error'
                ? 'border-rose-900/80 bg-[#211317] text-rose-200'
                : 'border-emerald-900/80 bg-[#111d19] text-emerald-200'
            }`}
          >
            <p>{message}</p>
            <button
              aria-label="Dismiss notification"
              className="text-current/60 hover:text-current"
              onClick={() => dismiss(id)}
              type="button"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </NotificationContext.Provider>
  );
}

export function useNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error('useNotifications must be used within NotificationProvider.');
  }
  return context;
}
