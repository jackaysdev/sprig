import webpush from "web-push";

/**
 * Sends a reminder to every phone and browser of one person. Supabase calls this every minute for the
 * reminders that are due (see supabase/reminders.sql), with the shared secret so nobody else can.
 */

type Body = {
  title: string;
  todoId: string;
  subscriptions: webpush.PushSubscription[];
};

type Request = { method?: string; headers: Record<string, string | string[] | undefined>; body: Body };
type Response = { status(code: number): Response; json(body: unknown): void; end(): void };

const SITE = "https://sprig-list.vercel.app";

export default async function handler(req: Request, res: Response) {
  const secret = process.env.PUSH_SECRET;
  if (req.method !== "POST" || !secret || req.headers["x-sprig-secret"] !== secret) {
    return res.status(401).end();
  }

  webpush.setVapidDetails(SITE, process.env.VITE_VAPID_PUBLIC_KEY!, process.env.VAPID_PRIVATE_KEY!);
  const { title, todoId, subscriptions = [] } = req.body;
  const payload = JSON.stringify({ title: "sprig", body: title, tag: todoId, url: "/" });

  const results = await Promise.allSettled(subscriptions.map((s) => webpush.sendNotification(s, payload)));

  // A phone that turned notifications off (or was reset) answers 404 or 410: forget it.
  const gone = subscriptions.filter((_, i) => {
    const r = results[i];
    return r.status === "rejected" && [404, 410].includes((r.reason as { statusCode?: number }).statusCode ?? 0);
  });
  await Promise.all(
    gone.map((s) =>
      fetch(`${process.env.VITE_SUPABASE_URL}/rest/v1/rpc/forget_push_subscription`, {
        method: "POST",
        headers: { apikey: process.env.VITE_SUPABASE_ANON_KEY!, "Content-Type": "application/json" },
        body: JSON.stringify({ p_secret: secret, p_endpoint: s.endpoint }),
      }),
    ),
  );

  res.status(200).json({ sent: results.filter((r) => r.status === "fulfilled").length, forgot: gone.length });
}
