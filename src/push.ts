import { supabase } from "./supabase";

/** Turning reminder notifications on and off for this phone or browser. */

const PUBLIC_KEY = import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined;

/** Inside the sprig Mac app, which shows reminders itself. */
export const inMacApp = !!(window as { webkit?: { messageHandlers?: { sprig?: unknown } } }).webkit?.messageHandlers?.sprig;

/** iPhones only allow notifications once sprig is on the home screen. */
export const needsHomeScreen =
  /iPhone|iPad/.test(navigator.userAgent) && !(navigator as { standalone?: boolean }).standalone;

/** The compact version for embedding in a page like Notion (`/?embed`): just the lists. */
export const isEmbed = new URLSearchParams(location.search).has("embed");

// Browsers generally don't let embedded pages ask for notifications, so an embed never offers them.
export const pushSupported = !!PUBLIC_KEY && "serviceWorker" in navigator && "PushManager" in window && !inMacApp && !isEmbed;

async function registration() {
  return navigator.serviceWorker.register("/sw.js");
}

export async function isSubscribed(): Promise<boolean> {
  if (!pushSupported || Notification.permission !== "granted") return false;
  const sub = await (await registration()).pushManager.getSubscription();
  return !!sub;
}

/** Asks for permission, subscribes, and saves the subscription so reminders reach this device. */
export async function subscribe(): Promise<"on" | "denied"> {
  if ((await Notification.requestPermission()) !== "granted") return "denied";
  const reg = await registration();
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToBytes(PUBLIC_KEY!) }));
  const json = sub.toJSON();
  const { error } = await supabase
    .from("push_subscriptions")
    .upsert({ endpoint: sub.endpoint, p256dh: json.keys!.p256dh, auth: json.keys!.auth });
  if (error) throw error;
  return "on";
}

export async function unsubscribe() {
  const sub = await (await registration()).pushManager.getSubscription();
  if (!sub) return;
  await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}

function urlBase64ToBytes(base64: string) {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

// ---- reminder times, in this device's time zone

/** A stored reminder as the value a datetime-local input wants ("2026-11-01T09:30"). */
export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "9a", "3:30p". */
export function shortTime(hours: number, minutes: number): string {
  return `${hours % 12 || 12}${minutes ? `:${String(minutes).padStart(2, "0")}` : ""}${hours < 12 ? "a" : "p"}`;
}

/** Short label for a row: "3:30p" today, "tue 9a" this week, "nov 12 9a" later. */
export function reminderLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = shortTime(d.getHours(), d.getMinutes());
  const days = Math.round((startOfDay(d) - startOfDay(now)) / 86_400_000);
  if (days === 0) return time;
  if (days === 1) return `tmrw ${time}`;
  if (days > 1 && days < 7) return `${d.toLocaleDateString(undefined, { weekday: "short" }).toLowerCase()} ${time}`;
  return `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" }).toLowerCase()} ${time}`;
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}
