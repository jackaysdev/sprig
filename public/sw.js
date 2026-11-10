// sprig's service worker: shows reminder notifications and opens sprig when one is tapped.
// It doesn't cache anything, so the app always loads fresh.

self.addEventListener("push", (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(
    self.registration.showNotification(data.title || "sprig", {
      body: data.body,
      tag: data.tag,
      icon: "/icon-192.png",
      badge: "/favicon-32.png",
      data: { url: data.url || "/" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows[0];
      return open ? open.focus() : self.clients.openWindow(event.notification.data.url);
    }),
  );
});
