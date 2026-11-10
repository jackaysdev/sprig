import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "./supabase";
import { isDemo } from "./useTodos";

export type BrainDump = {
  id: string;
  title: string;
  body: string;
  position: number;
};

type Status = "loading" | "ready" | "missing-table" | "error";

const DEMO_DUMPS: BrainDump[] = [
  { id: "d1", title: "brain dump", body: "book a dentist appointment\nideas for the garden\ntry that new coffee place", position: 0 },
  { id: "d2", title: "trip ideas", body: "beach weekend?\npack list\nfind a dog sitter", position: 1 },
];

/**
 * The signed-in user's brain dump pages, kept live across devices.
 * Typing updates the page right away; the save to Supabase waits for a short pause.
 */
export function useBrainDumps(userId: string) {
  const [dumps, setDumps] = useState<BrainDump[]>([]);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const timers = useRef(new Map<string, number>());
  const pending = useRef(new Map<string, Partial<BrainDump>>());

  const load = useCallback(async () => {
    if (isDemo) {
      setDumps(DEMO_DUMPS);
      setStatus("ready");
      return;
    }
    const { data, error } = await supabase.from("brain_dumps").select("id,title,body,position").order("position");
    if (error) {
      // The table only exists after brain-dumps.sql has been run.
      const missing = error.code === "42P01" || error.code === "PGRST205" || /does not exist|schema cache/i.test(error.message);
      setStatus(missing ? "missing-table" : "error");
      setError(error.message);
      return;
    }
    setDumps(data as BrainDump[]);
    setStatus("ready");
  }, []);

  useEffect(() => {
    void load();
    if (isDemo) return;
    const channel = supabase
      .channel(`dumps-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "brain_dumps" }, (p) => {
        if (p.eventType === "DELETE") {
          const id = (p.old as { id: string }).id;
          setDumps((l) => l.filter((d) => d.id !== id));
          return;
        }
        const row = p.new as BrainDump;
        // Don't overwrite a page while its own edits are still waiting to save.
        if (pending.current.has(row.id)) return;
        setDumps((l) =>
          (l.some((d) => d.id === row.id) ? l.map((d) => (d.id === row.id ? row : d)) : [...l, row]).sort(
            (a, b) => a.position - b.position,
          ),
        );
      })
      .subscribe();
    return () => void supabase.removeChannel(channel);
  }, [userId, load]);

  const flush = useCallback(async (id: string) => {
    const patch = pending.current.get(id);
    pending.current.delete(id);
    timers.current.delete(id);
    if (!patch || isDemo) return;
    const { error } = await supabase
      .from("brain_dumps")
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) setError(`couldn't save: ${error.message}`);
  }, []);

  // Save anything still pending if the page is closed or hidden.
  useEffect(() => {
    const flushAll = () => [...pending.current.keys()].forEach((id) => void flush(id));
    const onHide = () => document.visibilityState === "hidden" && flushAll();
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", flushAll);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", flushAll);
      flushAll();
    };
  }, [flush]);

  const update = useCallback(
    (id: string, patch: Partial<Pick<BrainDump, "title" | "body">>) => {
      const lowered = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, (v as string).toLowerCase()]));
      setDumps((l) => l.map((d) => (d.id === id ? { ...d, ...lowered } : d)));
      pending.current.set(id, { ...pending.current.get(id), ...lowered });
      window.clearTimeout(timers.current.get(id));
      timers.current.set(id, window.setTimeout(() => void flush(id), 700));
    },
    [flush],
  );

  const add = useCallback(() => {
    const dump: BrainDump = {
      id: crypto.randomUUID(),
      title: dumps.length ? `page ${dumps.length + 1}` : "brain dump",
      body: "",
      position: dumps.reduce((m, d) => Math.max(m, d.position), -1) + 1,
    };
    setDumps((l) => [...l, dump]);
    if (!isDemo) {
      void supabase
        .from("brain_dumps")
        .insert(dump)
        .then(({ error }) => error && setError(`couldn't save: ${error.message}`));
    }
    return dump.id;
  }, [dumps]);

  const remove = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id));
    pending.current.delete(id);
    setDumps((l) => l.filter((d) => d.id !== id));
    if (!isDemo) {
      void supabase
        .from("brain_dumps")
        .delete()
        .eq("id", id)
        .then(({ error }) => error && setError(`couldn't delete: ${error.message}`));
    }
  }, []);

  return { dumps, status, error, dismissError: () => setError(null), reload: load, add, update, remove };
}
