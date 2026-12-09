import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { dayFromNow, isExpired, localDay, TINT_NAMES, type Section, type Tint, type Todo } from "./types";

type Status = "loading" | "ready" | "error";

/** Local-only sample data for checking the layout on the dev server (`/?demo`). Never saved anywhere. */
export const isDemo = import.meta.env.DEV && new URLSearchParams(location.search).has("demo");
/** For checking the loading placeholders on the dev server (`/?demo&loading`). */
export const demoLoading = isDemo && new URLSearchParams(location.search).has("loading");

const DEMO_SECTIONS: Section[] = [
  { id: "s1", title: "home", tint: "sage", position: 0 },
  { id: "s2", title: "errands", tint: "mauve", position: 1 },
];
const DEMO_TODOS: Todo[] = [
  { id: "t1", section_id: "s1", title: "water the plants", is_done: false, is_priority: false, is_today: true, position: 0 },
  { id: "t2", section_id: "s1", title: "fold laundry", is_done: true, is_priority: false, is_today: true, position: 1, completed_at: new Date().toISOString() },
  { id: "t3", section_id: "s1", title: "plan saturday picnic", is_done: false, is_priority: false, is_today: false, position: 2, remind_at: new Date(new Date().setHours(33, 0, 0, 0)).toISOString() },
  { id: "t4", section_id: "s2", title: "pick up oat milk", is_done: false, is_priority: true, is_today: true, position: 0 },
  { id: "t5", section_id: "s2", title: "return library books", is_done: false, is_priority: false, is_today: true, position: 1, today_on: localDay(new Date(Date.now() - 2 * 86400000)) },
  { id: "t6", section_id: "s2", title: "call the dentist", is_done: false, is_priority: false, is_today: true, position: 2, today_on: localDay(new Date(Date.now() - 4 * 86400000)) },
  { id: "t7", section_id: "s1", title: "water the garden", is_done: false, is_priority: false, is_today: true, position: 3, today_on: localDay(new Date(Date.now() + 86400000)) },
  { id: "t8", section_id: "s2", title: "book a haircut", is_done: false, is_priority: false, is_today: true, position: 4, today_on: dayFromNow(9) },
];

/**
 * Loads the signed-in user's sections and to dos, keeps them live across devices
 * through Supabase realtime, and applies every change locally first so the app feels instant.
 * Row level security in the database keeps each person to their own rows.
 */
export function useTodos(userId: string) {
  const [sections, setSections] = useState<Section[]>([]);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // Re-check every minute so to dos done a day ago drop off without a reload.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const loadRef = useRef<() => Promise<void>>(async () => {});

  const load = useCallback(async () => {
    if (isDemo) {
      setSections(DEMO_SECTIONS);
      setTodos(DEMO_TODOS);
      setStatus("ready");
      return;
    }
    const [s, t] = await Promise.all([
      supabase.from("sections").select("id,title,tint,position").order("position"),
      // "*" so this works whether or not completed_at has been added yet.
      supabase.from("todos").select("*").order("position"),
    ]);
    if (s.error || t.error) {
      setError((s.error ?? t.error)!.message);
      setStatus("error");
      return;
    }
    setSections(s.data as Section[]);
    setTodos(t.data as Todo[]);
    setError(null);
    setStatus("ready");
  }, []);
  loadRef.current = load;

  useEffect(() => {
    void load();
    if (isDemo) return;

    const upsert = <T extends { id: string }>(list: T[], row: T) =>
      list.some((r) => r.id === row.id) ? list.map((r) => (r.id === row.id ? row : r)) : [...list, row];

    const channel = supabase
      .channel(`todos-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "sections" }, (p) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as { id: string }).id;
          setSections((l) => l.filter((r) => r.id !== id));
          setTodos((l) => l.filter((t) => t.section_id !== id));
        } else {
          setSections((l) => upsert(l, p.new as Section).sort((a, b) => a.position - b.position));
        }
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "todos" }, (p) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as { id: string }).id;
          setTodos((l) => l.filter((r) => r.id !== id));
        } else {
          setTodos((l) => upsert(l, p.new as Todo));
        }
      })
      .subscribe();

    // Catch up on anything missed while the phone was asleep or the tab was hidden.
    const onVisible = () => document.visibilityState === "visible" && void loadRef.current();
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [userId, load]);

  /** Runs a write; if the server refuses it, shows why and reloads the real state. */
  const write = useCallback(
    async (request: PromiseLike<{ error: { message: string } | null }>) => {
      if (isDemo) return;
      const { error } = await request;
      if (error) {
        setError(`couldn't save: ${error.message}`);
        void loadRef.current();
      }
    },
    [],
  );

  const nextPosition = (list: { position: number }[]) =>
    list.reduce((max, r) => Math.max(max, r.position), -1) + 1;

  // ---- sections

  const addSection = useCallback((title = "new section", pick?: Tint) => {
    const used = new Set(sections.map((s) => s.tint));
    const tint: Tint = pick ?? TINT_NAMES.find((t) => !used.has(t)) ?? "sage";
    const section: Section = {
      id: crypto.randomUUID(),
      title: title.trim().toLowerCase() || "new section",
      tint,
      position: nextPosition(sections),
    };
    setSections((l) => [...l, section]);
    void write(supabase.from("sections").insert(section));
    return section.id;
  }, [sections, write]);

  /** Saves a new section order (from dragging), writing only the positions that changed. */
  const reorderSections = useCallback(
    (ids: string[]) => {
      const next = ids.flatMap((id, i) => {
        const s = sections.find((x) => x.id === id);
        return s ? [{ ...s, position: i }] : [];
      });
      setSections(next);
      for (const s of next) {
        if (sections.find((x) => x.id === s.id)?.position !== s.position) {
          void write(supabase.from("sections").update({ position: s.position }).eq("id", s.id));
        }
      }
    },
    [sections, write],
  );

  /** Saves a new to do order within a section (from dragging), writing only the positions that changed. */
  const reorderTodos = useCallback(
    (ids: string[]) => {
      const position = new Map(ids.map((id, i) => [id, i]));
      setTodos((l) => l.map((t) => (position.has(t.id) ? { ...t, position: position.get(t.id)! } : t)));
      for (const t of todos) {
        const p = position.get(t.id);
        if (p !== undefined && p !== t.position) void write(supabase.from("todos").update({ position: p }).eq("id", t.id));
      }
    },
    [todos, write],
  );

  const updateSection = useCallback(
    (id: string, patch: Partial<Pick<Section, "title" | "tint">>) => {
      if (patch.title !== undefined) patch = { ...patch, title: patch.title.toLowerCase() };
      setSections((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));
      void write(supabase.from("sections").update(patch).eq("id", id));
    },
    [write],
  );

  const deleteSection = useCallback(
    (id: string) => {
      setSections((l) => l.filter((s) => s.id !== id));
      setTodos((l) => l.filter((t) => t.section_id !== id));
      void write(supabase.from("sections").delete().eq("id", id));
    },
    [write],
  );

  // ---- to dos

  // today_on only exists once supabase/today-dates.sql has run; until then, leave it out of writes.
  const hasTodayOn = isDemo || todos.some((t) => "today_on" in t);
  // today_position only exists once supabase/today-order.sql has run.
  const hasTodayOrder = isDemo || todos.some((t) => "today_position" in t);

  /** Saves a new order for the today list (from dragging), writing only the places that changed. */
  const reorderToday = useCallback(
    (ids: string[]) => {
      if (!hasTodayOrder) return;
      const place = new Map(ids.map((id, i) => [id, i]));
      setTodos((l) => l.map((t) => (place.has(t.id) ? { ...t, today_position: place.get(t.id)! } : t)));
      for (const t of todos) {
        const p = place.get(t.id);
        if (p !== undefined && p !== t.today_position) void write(supabase.from("todos").update({ today_position: p }).eq("id", t.id));
      }
    },
    [todos, write, hasTodayOrder],
  );


  const addTodo = useCallback(
    (sectionId: string, title: string, isToday = false, day = localDay()) => {
      const trimmed = title.trim().toLowerCase();
      if (!trimmed) return;
      const todo: Todo = {
        id: crypto.randomUUID(),
        section_id: sectionId,
        title: trimmed,
        is_done: false,
        is_priority: false,
        is_today: isToday,
        position: nextPosition(todos.filter((t) => t.section_id === sectionId)),
        ...(hasTodayOn && isToday ? { today_on: day } : {}),
      };
      setTodos((l) => [...l, todo]);
      void write(supabase.from("todos").insert(todo));
    },
    [todos, write, hasTodayOn],
  );

  const updateTodo = useCallback(
    (id: string, patch: Partial<Pick<Todo, "title" | "is_done" | "is_priority" | "is_today" | "remind_at" | "today_on" | "section_id" | "position">>) => {
      if (patch.title !== undefined) patch = { ...patch, title: patch.title.toLowerCase() };
      // Putting something in today starts its day over, so it isn't overdue.
      if (patch.is_today === true && hasTodayOn && patch.today_on === undefined) patch = { ...patch, today_on: localDay() };
      if (!hasTodayOn) delete patch.today_on;
      // The database stamps completed_at; mirror it locally so the 24 hours start right away.
      const local =
        patch.is_done === undefined ? {} : { completed_at: patch.is_done ? new Date().toISOString() : null };
      setTodos((l) => l.map((t) => (t.id === id ? { ...t, ...patch, ...local } : t)));
      void write(supabase.from("todos").update(patch).eq("id", id));
    },
    [write, hasTodayOn],
  );

  /** Saves a to do for a later day; it joins today then. */
  const saveForDay = useCallback((id: string, day: string) => updateTodo(id, { is_today: true, today_on: day }), [updateTodo]);

  /** Moves a to do into another section, at the end of its list. */
  const moveTodo = useCallback(
    (id: string, sectionId: string) =>
      updateTodo(id, { section_id: sectionId, position: nextPosition(todos.filter((t) => t.section_id === sectionId && t.id !== id)) }),
    [todos, updateTodo],
  );

  const deleteTodo = useCallback(
    (id: string) => {
      setTodos((l) => l.filter((t) => t.id !== id));
      void write(supabase.from("todos").delete().eq("id", id));
    },
    [write],
  );

  const clearCompleted = useCallback(
    (sectionId: string) => {
      setTodos((l) => l.filter((t) => !(t.section_id === sectionId && t.is_done)));
      void write(supabase.from("todos").delete().eq("section_id", sectionId).eq("is_done", true));
    },
    [write],
  );

  return {
    sections,
    todos: todos.filter((t) => !isExpired(t, now)),
    status,
    error,
    dismissError: () => setError(null),
    reload: load,
    addSection,
    reorderSections,
    reorderTodos,
    reorderToday,
    hasTodayOrder,
    updateSection,
    deleteSection,
    addTodo,
    saveForDay,
    moveTodo,
    hasTodayOn,
    updateTodo,
    deleteTodo,
    clearCompleted,
  };
}

export type TodoStore = ReturnType<typeof useTodos>;

/**
 * The daily notification time ("HH:MM"), shared by all your devices. Saved with this device's time zone.
 * `available` stays false until supabase/daily-today.sql has been run, which hides the setting.
 */
export function useDailyTime(userId: string) {
  const [time, setTime] = useState<string | null>(isDemo ? "20:00" : null);
  const [available, setAvailable] = useState(isDemo);

  useEffect(() => {
    if (isDemo) return;
    void supabase
      .from("user_settings")
      .select("daily_time")
      .maybeSingle()
      .then(({ data, error }) => {
        if (error) return;
        setAvailable(true);
        setTime(data?.daily_time?.slice(0, 5) ?? null);
      });
  }, [userId]);

  const save = useCallback(
    (next: string | null) => {
      const previous = time;
      setTime(next);
      if (isDemo) return;
      void supabase
        .from("user_settings")
        .upsert({
          user_id: userId,
          daily_time: next,
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          daily_last_sent: null, // a new time can go out today, even if the old one already did
        })
        .then(({ error }) => {
          if (error) setTime(previous);
        });
    },
    [time, userId],
  );

  return { time, available, save };
}
