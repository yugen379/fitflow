importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-app-compat.js');
importScripts('https://www.gstatic.com/firebasejs/10.13.0/firebase-messaging-compat.js');

firebase.initializeApp({
  apiKey: "AIzaSyCGgiaLaaAjfkNJxertfao55jnrIpoED9w",
  authDomain: "gen-lang-client-0893216108.firebaseapp.com",
  projectId: "gen-lang-client-0893216108",
  storageBucket: "gen-lang-client-0893216108.firebasestorage.app",
  messagingSenderId: "715686253437",
  appId: "1:715686253437:web:75501e3b0aedb2ead87214",
});

// Tested reminders: a tapped push that carries a logId is reported by the app
// (src/services/pushOpenService.ts). Registered BEFORE firebase.messaging(),
// whose own click handler stops other listeners for FCM-shown notifications.
// Pushes without a logId fall through to the handlers below, unchanged.
self.addEventListener('notificationclick', (event) => {
  const d = (event.notification && event.notification.data) || {};
  const logId = d.logId || (d.FCM_MSG && d.FCM_MSG.data && d.FCM_MSG.data.logId);
  if (typeof logId !== 'string' || !/^[A-Za-z0-9]{1,40}$/.test(logId)) return;
  event.stopImmediatePropagation();
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'fitflow-push-open', logId });
          return client.focus();
        }
      }
      if (self.clients.openWindow) return self.clients.openWindow('/?pushLog=' + encodeURIComponent(logId));
    })
  );
});

const messaging = firebase.messaging();

messaging.onBackgroundMessage((payload) => {
  const title = payload?.notification?.title || 'FitFlow';
  const options = {
    body: payload?.notification?.body || '',
    icon: '/icons/icon-192.webp',
    badge: '/favicon.svg',
    tag: payload?.data?.type || 'fitflow',
    data: payload?.data || {},
    vibrate: [120, 60, 120],
  };
  self.registration.showNotification(title, options);
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = event.notification?.data?.url || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) return client.focus();
      }
      if (self.clients.openWindow) return self.clients.openWindow(url);
    })
  );
});
