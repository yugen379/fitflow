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

// A tapped push is handed to the app (src/services/pushOpenService.ts), which
// reports its logId (tested reminders) and opens the screen its `type` is
// about. Registered BEFORE firebase.messaging(), whose own click handler stops
// other listeners for FCM-shown notifications. A push with neither a logId nor
// a type falls through to the handlers below, unchanged.
self.addEventListener('notificationclick', (event) => {
  const d = (event.notification && event.notification.data) || {};
  const fcm = (d.FCM_MSG && typeof d.FCM_MSG === 'object') ? d.FCM_MSG : {};
  const fcmData = fcm.data || {};
  const rawLog = d.logId || fcmData.logId;
  const logId = typeof rawLog === 'string' && /^[A-Za-z0-9]{1,40}$/.test(rawLog) ? rawLog : '';
  const rawType = d.type || fcmData.type;
  const pushType = typeof rawType === 'string' && /^[a-z_]{1,40}$/.test(rawType) ? rawType : '';
  if (!logId && !pushType) return;
  const rawTap = d._tap || fcm.messageId || fcm.fcmMessageId || logId;
  const tapId = typeof rawTap === 'string' && /^[A-Za-z0-9:_%.\-]{1,120}$/.test(rawTap) ? rawTap : '';
  event.stopImmediatePropagation();
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'fitflow-push-open', logId: logId || undefined, pushType: pushType || undefined, tapId: tapId || undefined });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        const q = new URLSearchParams();
        if (logId) q.set('pushLog', logId);
        if (pushType) q.set('pushType', pushType);
        if (tapId) q.set('pushTap', tapId);
        return self.clients.openWindow('/?' + q.toString());
      }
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
    // _tap: this message's id, so the app opens its screen once per tap.
    data: { ...(payload?.data || {}), _tap: payload?.messageId || '' },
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
