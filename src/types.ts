export type Tint = "sage" | "moss" | "slate" | "mauve" | "rust" | "clay" | "taupe";

/** The section colors: pastels from the aura mesh. The names are what's stored, so they stay the same across redesigns. */
export const TINTS: Record<Tint, string> = {
  sage: "#b9a8f5",
  moss: "#8fd3b6",
  slate: "#9ec8f2",
  mauve: "#d4a8f0",
  rust: "#f8b994",
  clay: "#f2d58c",
  taupe: "#f2a7c6",
};

export const TINT_NAMES = Object.keys(TINTS) as Tint[];

export type Section = {
  id: string;
  title: string;
  tint: Tint;
  position: number;
};

export type Todo = {
  id: string;
  section_id: string;
  title: string;
  is_done: boolean;
  is_priority: boolean;
  is_today: boolean;
  position: number;
  /** When it was checked off; set by the database (see supabase/auto-clear-done.sql). */
  completed_at?: string | null;
  /** When to send a reminder notification (see supabase/reminders.sql). */
  remind_at?: string | null;
  /** The day (YYYY-MM-DD, this device's calendar) it was put in today; older open ones show as overdue (see supabase/today-dates.sql). */
  today_on?: string | null;
  /** Its place in the today list, once today has been rearranged by dragging (see supabase/today-order.sql). */
  today_position?: number | null;
};

/** Today's date on this device, as YYYY-MM-DD. */
export function localDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The day that many days from today, as YYYY-MM-DD. */
export function dayFromNow(days: number): string {
  const now = new Date();
  return localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));
}

/** Saved for a later day (tomorrow or further out): it joins today when that day comes. */
export function isLater(todo: Todo, today = localDay()): boolean {
  return todo.is_today && !!todo.today_on && todo.today_on > today;
}

/** Whole days from one YYYY-MM-DD day to another. */
export function daysBetween(from: string, to: string): number {
  const at = (day: string) => {
    const [y, m, d] = day.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((at(to) - at(from)) / 86400000);
}

/** An open to do in today that was put there on an earlier day. */
export function isOverdue(todo: Todo, today = localDay()): boolean {
  return todo.is_today && !todo.is_done && !!todo.today_on && todo.today_on < today;
}

/** Checked-off to dos disappear 12 hours after they were checked off; the database deletes them hourly, and this hides them meanwhile. */
export const DONE_LIFETIME_MS = 12 * 60 * 60 * 1000;

export function isExpired(todo: Todo, now: number): boolean {
  return todo.is_done && !!todo.completed_at && now - Date.parse(todo.completed_at) > DONE_LIFETIME_MS;
}

/** Priority to dos first, then the order they were added. */
export function sortTodos(todos: Todo[]): Todo[] {
  return [...todos].sort(
    (a, b) => Number(b.is_priority) - Number(a.is_priority) || a.position - b.position,
  );
}
