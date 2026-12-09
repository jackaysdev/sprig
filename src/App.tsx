import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { isConfigured, supabase } from "./supabase";
import { demoLoading, isDemo, useDailyTime, useTodos, type TodoStore } from "./useTodos";
import { BrainDump } from "./BrainDump";
import { calm, EASE, ended } from "./motion";
import { setSoundOn, soundOn, tick } from "./sound";
import { inMacApp, isEmbed, isSubscribed, needsHomeScreen, pushSupported, reminderLabel, shortTime, subscribe, toLocalInput, unsubscribe } from "./push";
import { dayFromNow, daysBetween, isLater, isOverdue, localDay, sortTodos, TINT_NAMES, TINTS, type Section, type Tint, type Todo } from "./types";

// Set up front so the sign-in screen is compact in an embed too.
document.documentElement.classList.toggle("is-embed", isEmbed);
document.documentElement.classList.toggle("in-mac-app", inMacApp);
// The aura shifts a little with the season (northern hemisphere): fresh in spring, bright in summer, warm in fall, cool in winter.
document.documentElement.dataset.season = ["winter", "spring", "summer", "fall"][Math.floor(((new Date().getMonth() + 1) % 12) / 3)];

// ---------- motion

/**
 * How far down a card a row sits. Walks up through the offset parents, because anything mid-animation
 * (a card gliding in, say) becomes one, and that would change what a plain offsetTop is measured from.
 * Cards are position: relative, so the walk always ends at the card.
 */
function topWithin(row: HTMLElement, card: HTMLElement) {
  let top = 0;
  for (let el: HTMLElement | null = row; el && el !== card; el = el.offsetParent as HTMLElement | null) top += el.offsetTop;
  return top;
}

/**
 * Keeps a card smooth as its contents change: its height glides to the new size, rows slide to their new
 * spots (a checked-off to do drifting to the bottom, say), and new rows fade in. It compares the layout
 * after every render with the last one, so it needs no help from whatever made the change.
 */
function useListMotion(box: React.RefObject<HTMLElement>) {
  const last = useRef<{ height: number; rows: Map<string, number> } | null>(null);
  const resize = useRef<Animation | null>(null);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    // If it's mid-glide, carry on from where it is now rather than jumping.
    const gliding = resize.current?.playState === "running";
    const shownHeight = el.getBoundingClientRect().height;
    resize.current?.cancel();

    const height = el.offsetHeight;
    const rowEls = [...el.querySelectorAll<HTMLElement>("[data-row]")];
    const rows = new Map(rowEls.map((row) => [row.dataset.row!, topWithin(row, el)]));
    const prev = last.current;
    last.current = { height, rows };
    if (!prev || calm() || document.body.classList.contains("is-sorting")) return;

    const from = gliding ? shownHeight : prev.height;
    if (Math.abs(from - height) > 0.5) {
      resize.current = el.animate(
        [
          { height: `${from}px`, overflow: "hidden" },
          { height: `${height}px`, overflow: "hidden" },
        ],
        { duration: 320, easing: EASE },
      );
    }

    for (const row of rowEls) {
      const was = prev.rows.get(row.dataset.row!);
      const now = rows.get(row.dataset.row!)!;
      if (was === undefined) {
        row.animate([{ opacity: 0, transform: "translateX(-14px)" }, { opacity: 1, transform: "none" }], { duration: 380, easing: EASE });
      } else if (was !== now) {
        row.animate([{ transform: `translateY(${was - now}px)` }, { transform: "none" }], { duration: 320, easing: EASE });
      }
    }
  });
}

// ---------- root: setup → sign in → list

export function Root() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    if (!isConfigured) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  if (isDemo) return <TodoApp userId="demo" email="demo mode, nothing is saved" name="jackie" />;
  if (!isConfigured) return <SetupNeeded />;
  if (session === undefined) return <Splash />;
  if (!session) return <SignIn />;
  return (
    <TodoApp
      userId={session.user.id}
      email={session.user.email ?? ""}
      name={(session.user.user_metadata?.name as string | undefined) ?? ""}
    />
  );
}

/** The sprout, gently breathing, while sprig checks if you're signed in. Matches the one in index.html, so nothing jumps. */
function Splash() {
  return (
    <div className="boot" role="status" aria-label="loading sprig">
      <LeafMark size={72} />
    </div>
  );
}

/** Soft placeholder cards in the shape of your list, shown until it arrives. */
function ListSkeleton() {
  return (
    <div className="lists" role="status" aria-label="loading your list">
      <div className="lists__column">
        <SkeletonCard rows={3} titleWidth="30%" />
      </div>
      <div className="lists__column">
        <SkeletonCard rows={3} titleWidth="24%" order={1} />
        <SkeletonCard rows={2} titleWidth="34%" order={2} />
      </div>
    </div>
  );
}

function SkeletonCard({ rows, titleWidth, order = 0 }: { rows: number; titleWidth: string; order?: number }) {
  const widths = ["62%", "48%", "70%"];
  return (
    <div className="card skeleton" aria-hidden style={{ "--order": order } as CSSProperties}>
      <div className="skeleton__head">
        <span className="skeleton__bar skeleton__bar--title" style={{ width: titleWidth }} />
      </div>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton__row" key={i}>
          <span className="skeleton__check" />
          <span className="skeleton__bar" style={{ width: widths[i % widths.length] }} />
        </div>
      ))}
    </div>
  );
}

function SetupNeeded() {
  return (
    <main className="page page--narrow">
      <Brand large />
      <div className="group group--pad">
        <p>almost there. add your supabase project's url and anon key to a <code>.env</code> file:</p>
        <pre>{`VITE_SUPABASE_URL=https://….supabase.co\nVITE_SUPABASE_ANON_KEY=…`}</pre>
        <p className="muted">then restart the dev server.</p>
      </div>
    </main>
  );
}

/** Supabase's messages, in plainer words. */
function friendlyError(text: string) {
  const t = text.toLowerCase();
  if (t.includes("invalid login")) return "that email and password don't match. want to try again?";
  if (t.includes("email not confirmed")) return "check your email for the confirmation link first.";
  if (t.includes("already registered")) return "you already have an account with that email. try signing in.";
  if (t.includes("password should")) return "your password needs at least 6 characters.";
  return t;
}

function SignIn() {
  const [mode, setMode] = useState<"in" | "up">("in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const creating = mode === "up";
  const sheet = useRef<HTMLFormElement>(null);
  useListMotion(sheet);

  function switchTo(next: "in" | "up") {
    setMode(next);
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    if (!creating) {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      setBusy(false);
      if (error) setError(friendlyError(error.message));
      return;
    }
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: window.location.origin, data: { name: name.trim().toLowerCase() } },
    });
    setBusy(false);
    if (error) return setError(friendlyError(error.message));
    // For an email that's already signed up, Supabase replies as usual but with no identities.
    if (data.user?.identities?.length === 0) {
      setMode("in");
      return setError("you already have an account with that email. try signing in.");
    }
    if (!data.session) setSentTo(email);
  }

  if (sentTo) {
    return (
      <main className="login">
        <div className="login__hero"><Brand large /></div>
        <div className="login__sheet center">
          <p className="sheet__status">check your email</p>
          <p className="muted">we sent a link to {sentTo}. click it to finish, then come back here and sign in.</p>
          <button
            className="primary"
            onClick={() => {
              setSentTo(null);
              setMode("in");
              setPassword("");
            }}
          >
            back to sign in
          </button>
          {!isEmbed && <Credit />}
        </div>
      </main>
    );
  }

  return (
    <main className="login">
      <div className="login__hero"><Brand large /></div>
      <form className="login__sheet" ref={sheet} onSubmit={submit}>
        {creating && <p className="muted center reveal">welcome. this only takes a minute.</p>}
        {creating && (
          <input className="login__input reveal" aria-label="your name" placeholder="what should we call you?" autoComplete="given-name" required autoFocus value={name} onChange={(e) => setName(e.target.value.toLowerCase())} />
        )}
        <input className="login__input" type="email" aria-label="email" placeholder="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <div className="login__password">
          <input
            className="login__input"
            type={showPassword ? "text" : "password"}
            aria-label="password"
            placeholder={creating ? "create a password" : "password"}
            autoComplete={creating ? "new-password" : "current-password"}
            required
            minLength={6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button type="button" className="text-btn text-btn--link" aria-pressed={showPassword} onClick={() => setShowPassword((v) => !v)}>
            {showPassword ? "hide" : "show"}
          </button>
        </div>
        {creating && <p className="login__hint reveal">at least 6 characters.</p>}
        {error && <p className="error center reveal" role="alert">{error}</p>}
        <button className="primary" disabled={busy}>
          {busy ? "one sec…" : creating ? "create my account" : "sign in"}
        </button>
        <button type="button" className="text-btn text-btn--link" onClick={() => switchTo(creating ? "in" : "up")}>
          {creating ? "have an account? sign in" : "new here? create an account"}
        </button>
        {!isEmbed && <Credit />}
      </form>
    </main>
  );
}

// ---------- the list

type SheetState =
  | { type: "todo"; id: string }
  | { type: "when"; id: string }
  | { type: "add"; today?: boolean; sectionId?: string }
  | { type: "section"; id: string; isNew?: boolean }
  | { type: "daily" }
  | { type: "account" }
  | null;

type OpenSheet = (sheet: SheetState) => void;

function TodoApp({ userId, email, name }: { userId: string; email: string; name: string }) {
  const store = useTodos(userId);
  const drag = useSectionDrag(store);
  const daily = useDailyTime(userId);
  const [sheet, setSheet] = useState<SheetState>(null);
  const [dumpOpen, setDumpOpen] = useState(false);
  const [filter, setFilter] = useState("all");
  const remaining = store.todos.filter((t) => !t.is_done).length;
  const weekday = useWeekday();
  const doneToday = useMemo(() => {
    const today = new Date().toDateString();
    return store.todos.filter((t) => t.is_done && t.completed_at && new Date(t.completed_at).toDateString() === today).length;
    // weekday changes at midnight, so the count starts over with the day
  }, [store.todos, weekday]);

  useEffect(() => {
    document.title = name ? `sprig · ${name}'s to dos` : "sprig";
  }, [name]);

  const addSection = () => setSheet({ type: "section", id: store.addSection(), isNew: true });
  // On the today tab a new to do starts in today; on a section's tab, in that section.
  const openAdd = () =>
    setSheet({ type: "add", today: active === "today", sectionId: store.sections.some((s) => s.id === active) ? active : undefined });

  // A section that was deleted (maybe on another device) can't stay selected.
  const active = filter === "all" || filter === "today" || store.sections.some((s) => s.id === filter) ? filter : "all";
  const showToday = active === "all" || active === "today";
  const shownSections = drag.sections.filter((s) => active === "all" || active === s.id);
  const loading = store.status === "loading" || demoLoading;
  const hasSections = store.sections.length > 0 && !loading;

  return (
    <main className="page">
      {!isEmbed && (
        <header className="header">
          <Brand grown={doneToday} />
          <h1 className="title">
            <NameInput name={name} />
            {"'s to dos"}
          </h1>
          <p className="subtitle">
            {weekday}
            {!loading && `, ${remaining === 0 ? "all clear" : `${remaining} left across ${store.sections.length} ${store.sections.length === 1 ? "section" : "sections"}`}`}
          </p>
          {hasSections && <Filters sections={store.sections} active={active} onPick={setFilter} />}
          <div className="header__actions">
            <button className="circle-btn" aria-label="brain dump" title="brain dump" onClick={() => setDumpOpen(true)}>
              <NotebookIcon size={19} />
            </button>
            <button className="circle-btn" aria-label="add a to do or section" title="add a to do or section" onClick={openAdd}>
              <PlusIcon size={18} />
            </button>
          </div>
        </header>
      )}

      {store.error && (
        <div className="banner" role="alert">
          <span>{store.error}</span>
          <button className="text-btn" onClick={store.dismissError}>dismiss</button>
        </div>
      )}

      {loading && <ListSkeleton />}

      {!loading && !hasSections && (
        <div className="card card--empty center">
          <p>no sections yet.</p>
          <p className="muted">tap + to add your first one.</p>
        </div>
      )}

      {hasSections && (
        <div className={`lists${active === "all" ? "" : " lists--single"}`}>
          {showToday && (
            <div className="lists__column">
              <TodayCard store={store} dailyTime={daily.available ? daily.time : undefined} open={setSheet} />
              {active === "all" && store.hasTodayOn && <FutureCard store={store} open={setSheet} />}
            </div>
          )}
          {shownSections.length > 0 && (
            <div className="lists__column">
              {shownSections.map((section, i) => (
                <SectionCard
                  key={section.id}
                  order={i + 1}
                  drag={drag}
                  section={section}
                  todos={sortTodos(store.todos.filter((t) => t.section_id === section.id))}
                  store={store}
                  open={setSheet}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {isEmbed ? (
        <button className="embed-add" onClick={addSection}>
          <PlusIcon /> new section
        </button>
      ) : (
        <>
          <Credit />
          <AppMenu onDump={() => setDumpOpen(true)} onAccount={() => setSheet({ type: "account" })} />
          <BrainDump userId={userId} open={dumpOpen} onClose={() => setDumpOpen(false)} />
        </>
      )}

      <ActiveSheet sheet={sheet} close={() => setSheet(null)} store={store} daily={daily} email={email} />
    </main>
  );
}

/** Shows everything, today, or one section at a time. */
function Filters({ sections, active, onPick }: { sections: Section[]; active: string; onPick: (id: string) => void }) {
  const options = [{ id: "all", title: "all" }, { id: "today", title: "today" }, ...sections];
  const box = useRef<HTMLDivElement>(null);
  const [thumb, setThumb] = useState<{ x: number; width: number } | null>(null);

  // The white pill slides to whichever option is on.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>(".is-on");
      if (on) setThumb({ x: on.offsetLeft, width: on.offsetWidth });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, sections]);

  return (
    <div className="filters" role="group" aria-label="show" ref={box}>
      {thumb && <span className="filters__thumb" aria-hidden style={{ width: thumb.width, transform: `translateX(${thumb.x}px)` }} />}
      {options.map((o) => (
        <button key={o.id} className={`filters__item${o.id === active ? " is-on" : ""}`} aria-pressed={o.id === active} onClick={() => onPick(o.id)}>
          {o.title}
        </button>
      ))}
    </div>
  );
}

/** The round button in the bottom corner, with brain dump and account. */
function AppMenu({ onDump, onAccount }: { onDump: () => void; onAccount: () => void }) {
  return (
    <div className="app-menu">
      <Menu label="menu" className="app-menu__button" button={(open) => <span className="icon-swap" key={String(open)}>{open ? <XIcon size={22} /> : <DotsGridIcon />}</span>}>
        {(close) => (
          <>
            <button className="menu__item" onClick={() => { close(); onDump(); }}><NotebookIcon /> brain dump</button>
            <button className="menu__item" onClick={() => { close(); onAccount(); }}><PersonIcon /> account</button>
          </>
        )}
      </Menu>
    </div>
  );
}

// ---------- today

function TodayCard({ store, dailyTime, open }: { store: TodoStore; dailyTime: string | null | undefined; open: OpenSheet }) {
  // Today's to dos from every section: open priority ones, other open ones, then done.
  const today = localDay();
  const sectionOrder = useMemo(() => new Map(store.sections.map((s, i) => [s.id, i])), [store.sections]);
  // Open to dos put in today on an earlier day get their own spot at the top.
  const overdue = useMemo(
    () =>
      store.todos
        .filter((t) => isOverdue(t, today) && sectionOrder.has(t.section_id))
        .sort((a, b) => (a.today_on! < b.today_on! ? -1 : a.today_on! > b.today_on! ? 1 : a.position - b.position)),
    [store.todos, sectionOrder, today],
  );
  // Saved for tomorrow: shown quietly at the bottom until their day comes. Further out lives in the future card.
  const tomorrow = dayFromNow(1);
  const later = useMemo(
    () => store.todos.filter((t) => t.is_today && t.today_on === tomorrow && sectionOrder.has(t.section_id)).sort((a, b) => a.position - b.position),
    [store.todos, sectionOrder, tomorrow],
  );
  const entries = useMemo(() => {
    const list = store.todos
      .filter((t) => t.is_today && !isOverdue(t, today) && !isLater(t, today) && sectionOrder.has(t.section_id))
      // Dragged into an order: that order. Not yet: by section, then each section's own order.
      .sort(
        (a, b) =>
          (a.today_position ?? Infinity) - (b.today_position ?? Infinity) ||
          sectionOrder.get(a.section_id)! - sectionOrder.get(b.section_id)! ||
          a.position - b.position,
      );
    const undone = list.filter((t) => !t.is_done);
    return [...undone.filter((t) => t.is_priority), ...undone.filter((t) => !t.is_priority), ...list.filter((t) => t.is_done)];
  }, [store.todos, sectionOrder, today]);

  const date = new Date()
    .toLocaleDateString(undefined, { month: "short", day: "numeric" })
    .toLowerCase();

  const [adding, setAdding] = useState(false);
  const card = useRef<HTMLElement>(null);
  useListMotion(card);
  const rows = useRowDrag(entries, card, store.reorderToday, store.hasTodayOrder);
  const allDone = entries.length > 0 && entries.every((t) => t.is_done) && overdue.length === 0;

  return (
    <section className="card card--today" ref={card}>
      <div className="card__head">
        <SunIcon size={24} />
        <h2 className="card__title">today</h2>
        <span className="muted card__date">{date}</span>
        {/* undefined means the setting isn't available yet (supabase/daily-today.sql hasn't been run) */}
        {dailyTime !== undefined && (
          <button
            className="head-btn"
            aria-label={dailyTime ? `daily notification on, every day at ${clockLabel(dailyTime)}` : "daily notification off"}
            title={dailyTime ? `every day at ${clockLabel(dailyTime)}` : "daily notification"}
            onClick={() => open({ type: "daily" })}
          >
            <BellIcon on={!!dailyTime} size={20} />
          </button>
        )}
        <AddButton label="add something for today" onClick={() => setAdding(true)} />
      </div>

      {overdue.length > 0 && (
        <div className="overdue">
          <p className="overdue__label">from earlier</p>
          {overdue.map((todo) => {
            const section = store.sections.find((s) => s.id === todo.section_id)!;
            return <TaskRow key={todo.id} todo={todo} section={section} store={store} open={open} inToday overdueOn={todo.today_on!} />;
          })}
        </div>
      )}

      {entries.length === 0 && overdue.length === 0 && !adding && <p className="muted card__empty">nothing for today yet. add one here, or turn on today in a to do's options.</p>}

      {allDone && !adding && <TodayClear />}

      {rows.todos.map((todo) => {
        const section = store.sections.find((s) => s.id === todo.section_id)!;
        return <TaskRow key={todo.id} todo={todo} section={section} store={store} open={open} inToday drag={rows.row(todo)} />;
      })}

      {adding && <TodayAdd store={store} onClose={() => setAdding(false)} />}

      {later.length > 0 && (
        <div className="later">
          <p className="overdue__label">tomorrow</p>
          {later.map((todo) => {
            const section = store.sections.find((s) => s.id === todo.section_id)!;
            return <TaskRow key={todo.id} todo={todo} section={section} store={store} open={open} inToday saved />;
          })}
        </div>
      )}
    </section>
  );
}

/** To dos saved for a day after tomorrow, soonest first. Each joins tomorrow, then today, by itself. */
function FutureCard({ store, open }: { store: TodoStore; open: OpenSheet }) {
  const tomorrow = dayFromNow(1);
  const entries = store.todos
    .filter((t) => isLater(t) && t.today_on! > tomorrow && store.sections.some((s) => s.id === t.section_id))
    .sort((a, b) => a.today_on!.localeCompare(b.today_on!) || a.position - b.position);
  const [adding, setAdding] = useState(false);
  const card = useRef<HTMLElement>(null);
  useListMotion(card);

  // Nothing saved for later: stay out of the way. The + panel and a to do's options can still save for a day.
  if (entries.length === 0 && !adding) return null;

  return (
    <section className="card" ref={card}>
      <div className="card__head">
        <CalendarIcon size={22} />
        <h2 className="card__title">future</h2>
        <span className="muted card__count">{entries.filter((t) => !t.is_done).length || ""}</span>
        <AddButton label="add something for a future day" onClick={() => setAdding(true)} />
      </div>
      {entries.map((todo) => (
        <TaskRow key={todo.id} todo={todo} section={store.sections.find((s) => s.id === todo.section_id)!} store={store} open={open} inToday saved savedFor={todo.today_on!} />
      ))}
      {adding && <TodayAdd future store={store} onClose={() => setAdding(false)} />}
    </section>
  );
}

// ---------- sections

function SectionCard({
  order,
  drag,
  section,
  todos,
  store,
  open,
}: {
  order: number;
  drag: SectionDrag;
  section: Section;
  todos: Todo[];
  store: TodoStore;
  open: OpenSheet;
}) {
  const remaining = todos.filter((t) => !t.is_done).length;
  const [adding, setAdding] = useState(false);
  const card = useRef<HTMLElement | null>(null);
  const dragRef = drag.cardRef(section.id);
  useListMotion(card);
  const rows = useRowDrag(todos, card, store.reorderTodos);

  return (
    <section
      className={`card${drag.draggingId === section.id ? " is-dragging" : ""}`}
      style={{ "--tint": TINTS[section.tint], "--order": order, "--from": order % 2 ? 1 : -1 } as CSSProperties}
      ref={(el) => {
        card.current = el;
        dragRef(el);
      }}
    >
      <div className="card__head card__head--section" {...drag.head(section.id)}>
        <span className="aura-dot" aria-hidden />
        <h2 className="card__title">
          <button
            className="card__title-btn"
            title="section options. press and hold to move."
            onClick={() => open({ type: "section", id: section.id })}
            onKeyDown={drag.keys(section.id)}
          >
            {section.title}
          </button>
        </h2>
        <span className="muted card__count">
          {remaining === 0 && todos.length > 0 ? <span className="sparkle" aria-label="all done">✦</span> : remaining}
        </span>
        <AddButton label="add a to do" onClick={() => setAdding(true)} />
        {store.sections.length > 1 && (
          <span className="card__grip" aria-hidden title="drag to move">
            <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor"><circle cx="2.5" cy="3" r="1.4" /><circle cx="7.5" cy="3" r="1.4" /><circle cx="2.5" cy="8" r="1.4" /><circle cx="7.5" cy="8" r="1.4" /><circle cx="2.5" cy="13" r="1.4" /><circle cx="7.5" cy="13" r="1.4" /></svg>
          </span>
        )}
      </div>

      {todos.length === 0 && !adding && <p className="muted card__empty">nothing here yet.</p>}

      {rows.todos.map((todo) => (
        <TaskRow key={todo.id} todo={todo} section={section} store={store} open={open} drag={rows.row(todo)} />
      ))}

      {adding && <AddRow placeholder="add a to do" onAdd={(title) => store.addTodo(section.id, title)} onClose={() => setAdding(false)} />}
    </section>
  );
}

type RowDrag = {
  /** Whether this row can move (open, with another row of its kind to trade places with). */
  canDrag: boolean;
  ref: (el: HTMLDivElement | null) => void;
  handlers: Partial<React.HTMLAttributes<HTMLDivElement>>;
};

/**
 * Moving a to do within its section: press and hold the row (or just drag it, with a mouse). It lifts and
 * follows the pointer, the rows around it slide aside, and the order saves on release. Flagged to dos
 * always list first and checked-off ones last, so a row moves among the rows of its own kind.
 */
function useRowDrag(todos: Todo[], card: React.RefObject<HTMLElement | null>, save: (ids: string[]) => void, enabled = true) {
  const [drag, setDrag] = useState<{ id: string; grab: number; order: string[]; y: number } | null>(null);
  const rows = useRef(new Map<string, HTMLDivElement>());
  const press = useRef<{ x: number; y: number; timer?: number; start: () => void; finger: boolean } | null>(null);
  const dragging = useRef(false);
  const justDragged = useRef(false);
  const kind = (t: Todo) => (t.is_done ? 2 : t.is_priority ? 0 : 1);
  const byId = new Map(todos.map((t) => [t.id, t]));
  const ordered = drag ? drag.order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])) : todos;
  const cardTop = () => (card.current ? card.current.getBoundingClientRect().top + window.scrollY : 0);

  // Keep the lifted row under the pointer.
  useLayoutEffect(() => {
    if (!drag) return;
    const el = rows.current.get(drag.id);
    if (el) el.style.transform = `translateY(${drag.y - drag.grab - cardTop() - el.offsetTop}px)`;
  });

  useEffect(() => {
    document.body.classList.toggle("is-sorting", !!drag);
  }, [drag]);

  // The other rows slide out of the way as the lifted one passes them.
  const tops = useRef(new Map<string, number>());
  const dragOrder = drag?.order;
  const draggingId = drag?.id;
  useLayoutEffect(() => {
    if (!dragOrder) {
      tops.current.clear();
      return;
    }
    rows.current.forEach((el, id) => {
      const top = el.offsetTop;
      const was = tops.current.get(id);
      tops.current.set(id, top);
      if (id !== draggingId && was !== undefined && was !== top && !calm()) {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 200, easing: EASE });
      }
    });
  }, [dragOrder, draggingId]);

  // While a finger is dragging a row, the page mustn't scroll underneath it.
  useEffect(() => {
    const stop = (e: TouchEvent) => dragging.current && e.preventDefault();
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, []);

  function cancelPress() {
    if (press.current?.timer) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  function move(pageY: number) {
    setDrag((d) => {
      if (!d) return d;
      const el = rows.current.get(d.id);
      const me = byId.get(d.id);
      if (!el || !me) return d;
      const center = pageY - d.grab + el.offsetHeight / 2 - cardTop();
      // Only rows of the same kind trade places.
      const same = d.order.filter((id) => id !== d.id && byId.get(id) && kind(byId.get(id)!) === kind(me));
      const index = same.filter((id) => {
        const r = rows.current.get(id);
        return !!r && r.offsetTop + r.offsetHeight / 2 < center;
      }).length;
      const group = [...same.slice(0, index), d.id, ...same.slice(index)];
      let g = 0;
      const order = d.order.map((id) => (byId.get(id) && kind(byId.get(id)!) === kind(me) ? group[g++] : id));
      return { ...d, y: pageY, order: order.join() === d.order.join() ? d.order : order };
    });
  }

  function finish() {
    cancelPress();
    if (!dragging.current) return;
    dragging.current = false;
    // The release also counts as a click on the row; don't open its options.
    justDragged.current = true;
    window.setTimeout(() => (justDragged.current = false), 60);
    if (!drag) return;
    const el = rows.current.get(drag.id);
    if (el) {
      const held = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
      el.style.transform = "";
      if (held && !calm()) el.animate([{ transform: `translateY(${held}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
    }
    if (drag.order.join() !== todos.map((t) => t.id).join()) save(drag.order);
    setDrag(null);
  }

  return {
    todos: ordered,
    row: (todo: Todo): RowDrag => ({
      canDrag: enabled && !todo.is_done && todos.filter((t) => kind(t) === kind(todo)).length > 1,
      ref: (el) => {
        if (el) rows.current.set(todo.id, el);
        else rows.current.delete(todo.id);
      },
      handlers: {
        "data-lifted": drag?.id === todo.id ? "" : undefined,
        onPointerDown(e) {
          // Checked-off rows stay put, and the check and quick buttons are just buttons.
          if (!enabled || e.button !== 0 || todo.is_done || (e.target as Element).closest(".check, .row__btn, .text-btn, input")) return;
          if (todos.filter((t) => kind(t) === kind(todo)).length < 2) return;
          const target = e.currentTarget;
          const { pointerId, clientX: x, clientY: y } = e;
          const start = () => {
            const el = rows.current.get(todo.id);
            if (!el) return;
            target.setPointerCapture(pointerId);
            dragging.current = true;
            navigator.vibrate?.(10);
            const pageY = (press.current?.y ?? y) + window.scrollY;
            setDrag({ id: todo.id, grab: pageY - cardTop() - el.offsetTop, order: todos.map((t) => t.id), y: pageY });
          };
          const finger = e.pointerType === "touch";
          // The handle lifts at once; anywhere else on the row, a finger holds first so scrolling still works.
          if (finger && (e.target as Element).closest(".row__grip")) {
            press.current = { x, y, start, finger };
            start();
            return;
          }
          press.current = { x, y, start, finger, timer: finger ? window.setTimeout(start, 350) : undefined };
        },
        onPointerMove(e) {
          const p = press.current;
          if (p && !dragging.current) {
            const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
            // A finger that moves early is scrolling; a mouse that moves is dragging.
            if (p.finger && moved > 8) cancelPress();
            else if (!p.finger && moved > 6) p.start();
            return;
          }
          if (!dragging.current) return;
          if (e.clientY < 60) window.scrollBy(0, -12);
          else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
          move(e.clientY + window.scrollY);
        },
        onPointerUp: finish,
        onPointerCancel: finish,
        onContextMenu(e) {
          if (press.current || dragging.current) e.preventDefault();
        },
        onClickCapture(e) {
          if (justDragged.current) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
      } as Partial<React.HTMLAttributes<HTMLDivElement>>,
    }),
  };
}

/** Signing out on purpose. Inside the sprig Mac app, also tells the app, which otherwise signs the page back in. */
function signOut() {
  (window as { webkit?: { messageHandlers?: { sprig?: { postMessage(m: string): void } } } }).webkit?.messageHandlers?.sprig?.postMessage("signOut");
  void supabase.auth.signOut();
}

/**
 * Moving a section: press and hold its header (or just drag it, with a mouse). The card lifts and follows
 * the pointer, the others shift as it passes their middle, and the order saves on release. The arrow keys
 * work on its title too. Today isn't a section, so it always stays on top.
 */
function useSectionDrag(store: TodoStore) {
  const [drag, setDrag] = useState<{ id: string; grab: number; order: string[]; y: number } | null>(null);
  const cards = useRef(new Map<string, HTMLElement>());
  const press = useRef<{ x: number; y: number; timer?: number; start: () => void; finger: boolean } | null>(null);
  const dragging = useRef(false);
  const justDragged = useRef(false);
  const ids = drag?.order ?? store.sections.map((s) => s.id);
  const sections = ids.flatMap((id) => store.sections.filter((s) => s.id === id));

  // Keep the lifted card under the pointer, measured after every reorder so it never jumps.
  useLayoutEffect(() => {
    if (!drag) return;
    const el = cards.current.get(drag.id);
    if (el) el.style.transform = `translateY(${drag.y - drag.grab - el.offsetTop}px)`;
  }, [drag]);

  useEffect(() => {
    document.body.classList.toggle("is-sorting", !!drag);
  }, [drag]);

  // The other cards slide out of the way as the lifted one passes them.
  const tops = useRef(new Map<string, number>());
  const dragOrder = drag?.order;
  const draggingId = drag?.id;
  useLayoutEffect(() => {
    if (!dragOrder) {
      tops.current.clear();
      return;
    }
    cards.current.forEach((el, id) => {
      const top = el.offsetTop;
      const was = tops.current.get(id);
      tops.current.set(id, top);
      if (id !== draggingId && was !== undefined && was !== top && !calm()) {
        el.animate([{ transform: `translateY(${was - top}px)` }, { transform: "none" }], { duration: 240, easing: EASE });
      }
    });
  }, [dragOrder, draggingId]);

  // While a finger is dragging a section, the page mustn't scroll underneath it.
  useEffect(() => {
    const stop = (e: TouchEvent) => dragging.current && e.preventDefault();
    document.addEventListener("touchmove", stop, { passive: false });
    return () => document.removeEventListener("touchmove", stop);
  }, []);

  function cancelPress() {
    if (press.current?.timer) window.clearTimeout(press.current.timer);
    press.current = null;
  }

  function move(pageY: number) {
    setDrag((d) => {
      if (!d) return d;
      const el = cards.current.get(d.id);
      if (!el) return d;
      const center = pageY - d.grab + el.offsetHeight / 2;
      const others = d.order.filter((id) => id !== d.id);
      const index = others.filter((id) => {
        const c = cards.current.get(id);
        return !!c && c.offsetTop + c.offsetHeight / 2 < center;
      }).length;
      const order = [...others.slice(0, index), d.id, ...others.slice(index)];
      return { ...d, y: pageY, order: order.join() === d.order.join() ? d.order : order };
    });
  }

  function finish() {
    cancelPress();
    if (!dragging.current) return;
    dragging.current = false;
    // The release also counts as a click on the title; don't open its options.
    justDragged.current = true;
    window.setTimeout(() => (justDragged.current = false), 60);
    if (!drag) return;
    const el = cards.current.get(drag.id);
    if (el) {
      // Settle into its new spot from wherever it was let go.
      const held = new DOMMatrixReadOnly(getComputedStyle(el).transform).m42;
      el.style.transform = "";
      if (held && !calm()) el.animate([{ transform: `translateY(${held}px)` }, { transform: "none" }], { duration: 260, easing: EASE });
    }
    if (drag.order.join() !== store.sections.map((s) => s.id).join()) store.reorderSections(drag.order);
    setDrag(null);
  }

  return {
    sections,
    draggingId: drag?.id ?? null,
    cardRef: (id: string) => (el: HTMLElement | null) => {
      if (el) cards.current.set(id, el);
      else cards.current.delete(id);
    },
    head: (id: string) => ({
      onPointerDown(e: React.PointerEvent<HTMLDivElement>) {
        // Only one section at a time can't be reordered, and the + is just a button.
        if (e.button !== 0 || store.sections.length < 2 || (e.target as Element).closest(".head-btn")) return;
        const target = e.currentTarget;
        const { pointerId, clientX: x, clientY: y } = e;
        const start = () => {
          const el = cards.current.get(id);
          if (!el) return;
          target.setPointerCapture(pointerId);
          dragging.current = true;
          navigator.vibrate?.(10);
          const pageY = (press.current?.y ?? y) + window.scrollY;
          setDrag({ id, grab: pageY - el.offsetTop, order: store.sections.map((s) => s.id), y: pageY });
        };
        const finger = e.pointerType === "touch";
        press.current = { x, y, start, finger, timer: finger ? window.setTimeout(start, 350) : undefined };
      },
      onPointerMove(e: React.PointerEvent<HTMLDivElement>) {
        const p = press.current;
        if (p && !dragging.current) {
          const moved = Math.hypot(e.clientX - p.x, e.clientY - p.y);
          // A finger that moves early is scrolling; a mouse that moves is dragging.
          if (p.finger && moved > 8) cancelPress();
          else if (!p.finger && moved > 6) p.start();
          return;
        }
        if (!dragging.current) return;
        // Scroll along when dragging near the top or bottom of the screen.
        if (e.clientY < 60) window.scrollBy(0, -12);
        else if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
        move(e.clientY + window.scrollY);
      },
      onPointerUp: finish,
      onPointerCancel: finish,
      onContextMenu(e: React.MouseEvent) {
        if (press.current || dragging.current) e.preventDefault();
      },
      onClickCapture(e: React.MouseEvent) {
        if (justDragged.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      },
    }),
    keys: (id: string) => (e: React.KeyboardEvent<HTMLButtonElement>) => {
      const step = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
      const order = store.sections.map((s) => s.id);
      const from = order.indexOf(id);
      const to = from + step;
      if (!step || to < 0 || to >= order.length) return;
      e.preventDefault();
      order.splice(from, 1);
      order.splice(to, 0, id);
      store.reorderSections(order);
    },
  };
}

type SectionDrag = ReturnType<typeof useSectionDrag>;

// ---------- rows

function TaskRow({
  todo,
  section,
  store,
  open,
  inToday = false,
  overdueOn,
  saved = false,
  savedFor,
  drag,
}: {
  todo: Todo;
  section: Section;
  store: TodoStore;
  open: OpenSheet;
  inToday?: boolean;
  /** For overdue rows in today: the day it was put in today. */
  overdueOn?: string;
  /** Saved for a later day. */
  saved?: boolean;
  /** For rows in the future card: the day it's saved for. */
  savedFor?: string;
  /** Lets the row be dragged to a new spot in its section. */
  drag?: RowDrag;
}) {
  const [bursts, setBursts] = useState(0);
  const rowEl = useRef<HTMLDivElement | null>(null);

  // Slips away first, then the rows below close the gap.
  function remove() {
    const el = rowEl.current;
    if (!el || calm()) return store.deleteTodo(todo.id);
    const out = el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateX(18px)" }], { duration: 170, easing: "ease-in", fill: "forwards" });
    void ended(out, 170).then(() => store.deleteTodo(todo.id));
  }

  function toggleDone() {
    if (!todo.is_done) {
      tick();
      setBursts((n) => n + 1);
      navigator.vibrate?.(12);
    }
    store.updateTodo(todo.id, { is_done: !todo.is_done });
  }

  // In today the sun is implied, so only the flag shows at rest there.
  const inTodayNow = todo.is_today && !isLater(todo);
  const showSun = inTodayNow && !inToday;
  const upcoming = !!todo.remind_at && Date.parse(todo.remind_at) > Date.now();

  return (
    <div className={`row${todo.is_done ? " is-done" : ""}${(overdueOn || saved) && !todo.is_done ? " row--later" : ""}`} data-row={todo.id}
      ref={(el) => {
        rowEl.current = el;
        drag?.ref(el);
      }}
      {...drag?.handlers}
    >
      <button className="check" key={bursts} onClick={toggleDone} aria-label={todo.is_done ? "mark not done" : "mark done"}>
        <span className={`check__dot${bursts ? " pop" : ""}`}>{todo.is_done && <CheckIcon />}</span>
        {bursts > 0 && <Confetti />}
      </button>

      <div className="row__body">
        <button className="row__title" onClick={() => open({ type: "todo", id: todo.id })}>
          {todo.title}
        </button>

        {overdueOn && !todo.is_done ? (
          /* Overdue: when it was from, with today or not today. After a few days it asks whether it's still wanted. */
          daysBetween(overdueOn, localDay()) >= 3 ? (
            <div className="row__overdue">
              <span className="row__from">still want this?</span>
              <button className="text-btn row__bring" onClick={() => store.updateTodo(todo.id, { today_on: localDay() })} aria-label={`keep ${todo.title}, move it to today`}>
                keep
              </button>
              <button className="text-btn row__bring row__bring--quiet" onClick={() => open({ type: "when", id: todo.id })} aria-label={`move ${todo.title} to a later day`}>
                later
              </button>
              <button className="text-btn row__bring row__bring--quiet" onClick={remove} aria-label={`let go of ${todo.title}`}>
                let go
              </button>
            </div>
          ) : (
            <div className="row__overdue">
              <span className="row__from">{dayLabel(overdueOn)}</span>
              <button className="text-btn row__bring" onClick={() => store.updateTodo(todo.id, { today_on: localDay() })} aria-label={`move ${todo.title} to today`}>
                to today
              </button>
              <button className="text-btn row__bring row__bring--quiet" onClick={() => open({ type: "when", id: todo.id })} aria-label={`move ${todo.title} to a later day`}>
                later
              </button>
              <button className="text-btn row__bring row__bring--quiet" onClick={() => store.updateTodo(todo.id, { is_today: false })} aria-label={`take ${todo.title} out of today`}>
                not today
              </button>
            </div>
          )
        ) : saved && !todo.is_done ? (
          <div className="row__overdue">
            {savedFor && <span className="row__from row__from--future">{dayLabel(savedFor)}</span>}
            <button className="text-btn row__bring" onClick={() => store.updateTodo(todo.id, { today_on: localDay() })} aria-label={`move ${todo.title} to today`}>
              to today
            </button>
            <button className="text-btn row__bring row__bring--quiet" onClick={() => open({ type: "when", id: todo.id })} aria-label={`change the day for ${todo.title}`}>
              change day
            </button>
          </div>
        ) : todo.is_done ? (
          /* Checked-off to dos clear themselves after 12 hours; the trash removes one for good right away. */
          <button className="row__btn row__trash" onClick={remove} title="delete for good" aria-label="delete for good">
            <TrashIcon />
          </button>
        ) : (
          /* At rest only the markers that are on show. With a mouse, quick buttons fade in over them on hover. */
          <div className="row__end">
            <div className="row__markers" aria-hidden>
              {upcoming && (
                <span className="row__remind">
                  <BellIcon /> {reminderLabel(todo.remind_at!)}
                </span>
              )}
              {todo.is_priority && <FlagIcon filled />}
              {isLater(todo) && <span className="row__remind">{dayLabel(todo.today_on!)}</span>}
              {showSun && <SunIcon filled />}
            </div>
            <div className="row__actions">
              <button className="row__btn" onClick={() => open({ type: "todo", id: todo.id })} title={upcoming ? "change reminder" : "remind me"} aria-label={upcoming ? "change reminder" : "remind me"}>
                <BellIcon on={upcoming} />
              </button>
              <button
                className="row__btn"
                onClick={() => store.updateTodo(todo.id, { is_priority: !todo.is_priority })}
                title={todo.is_priority ? "remove priority" : "mark as priority"}
                aria-label={todo.is_priority ? "remove priority" : "mark as priority"}
              >
                <FlagIcon filled={todo.is_priority} />
              </button>
              <button
                className="row__btn"
                onClick={() => store.updateTodo(todo.id, { is_today: !inTodayNow })}
                title={inTodayNow ? "remove from today" : "add to today"}
                aria-label={inTodayNow ? "remove from today" : "add to today"}
              >
                <SunIcon filled={inTodayNow} />
              </button>
              {store.hasTodayOn && (
                <button className="row__btn" onClick={() => open({ type: "when", id: todo.id })} title="move to a later day" aria-label="move to a later day">
                  <CalendarIcon />
                </button>
              )}
              <button className="row__btn" onClick={remove} title="delete to do" aria-label="delete to do">
                <XIcon />
              </button>
            </div>
          </div>
        )}

        {/* on a phone there's no hover, so today's rows keep the calendar out */}
        {inToday && !todo.is_done && !overdueOn && !saved && store.hasTodayOn && (
          <button className="row__btn row__when" onClick={() => open({ type: "when", id: todo.id })} aria-label={`move ${todo.title} to a later day`}>
            <CalendarIcon />
          </button>
        )}

        {inToday && (
          <span className="row__section" title={section.title} style={{ "--tint": TINTS[section.tint] } as CSSProperties}>
            {section.title}
          </span>
        )}
      </div>
      {drag && (
        <span className={`row__grip${drag.canDrag ? "" : " is-off"}`} aria-hidden title={drag.canDrag ? "drag to move" : undefined}>
          <svg width="10" height="16" viewBox="0 0 10 16" fill="currentColor"><circle cx="2.5" cy="3" r="1.4" /><circle cx="7.5" cy="3" r="1.4" /><circle cx="2.5" cy="8" r="1.4" /><circle cx="7.5" cy="8" r="1.4" /><circle cx="2.5" cy="13" r="1.4" /><circle cx="7.5" cy="13" r="1.4" /></svg>
        </span>
      )}
    </div>
  );
}

/** "yesterday", "tomorrow", or a short date like "nov 14", for a YYYY-MM-DD day. */
function dayLabel(day: string) {
  if (day === dayFromNow(-1)) return "yesterday";
  if (day === dayFromNow(1)) return "tomorrow";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: "short", day: "numeric" }).toLowerCase();
}

// ---------- sheets: the panels that slide up from the bottom

function ActiveSheet({
  sheet,
  close,
  store,
  daily,
  email,
}: {
  sheet: SheetState;
  close: () => void;
  store: TodoStore;
  daily: ReturnType<typeof useDailyTime>;
  email: string;
}) {
  if (sheet?.type === "todo") {
    const todo = store.todos.find((t) => t.id === sheet.id);
    return todo ? <TodoSheet todo={todo} store={store} close={close} /> : null;
  }
  if (sheet?.type === "when") {
    const todo = store.todos.find((t) => t.id === sheet.id);
    return todo ? <WhenSheet todo={todo} store={store} close={close} /> : null;
  }
  if (sheet?.type === "add") return <AddSheet store={store} close={close} startToday={!!sheet.today} startSection={sheet.sectionId} />;
  if (sheet?.type === "section") {
    const section = store.sections.find((s) => s.id === sheet.id);
    return section ? <SectionSheet section={section} isNew={!!sheet.isNew} store={store} close={close} /> : null;
  }
  if (sheet?.type === "daily") return <DailySheet time={daily.time} save={daily.save} close={close} />;
  if (sheet?.type === "account") return <AccountSheet email={email} close={close} />;
  return null;
}

function Sheet({
  title,
  close,
  leaveRef,
  head,
  children,
}: {
  title: string;
  close: () => void;
  /** Lets the panel's contents close it with the same slide, then act (deleting something, say). */
  leaveRef?: React.MutableRefObject<() => Promise<void>>;
  /** Shown in place of the title, in the middle of the top bar. */
  head?: ReactNode;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLButtonElement>(null);
  const leaving = useRef(false);
  const [returnFocus] = useState(() => document.activeElement as HTMLElement | null);

  // Leave any field first, so what you typed saves before the panel goes away.
  function leave(): Promise<void> {
    (document.activeElement as HTMLElement | null)?.blur();
    if (leaving.current) return Promise.resolve();
    leaving.current = true;
    const el = panel.current;
    if (!el || calm()) {
      close();
      return Promise.resolve();
    }
    const wide = window.matchMedia("(min-width: 700px)").matches;
    backdrop.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease", fill: "forwards" });
    const duration = wide ? 160 : 240;
    const out = el.animate(
      wide ? [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(10px)" }] : [{ transform: "none" }, { transform: "translateY(100%)" }],
      { duration, easing: "cubic-bezier(0.4, 0, 0.7, 0.2)", fill: "forwards" },
    );
    return ended(out, duration).then(close);
  }
  if (leaveRef) leaveRef.current = leave;

  useEffect(() => {
    const el = panel.current;
    if (el && !el.contains(document.activeElement)) el.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") void leave();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      returnFocus?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="sheet-wrap">
      <button className="sheet__backdrop" aria-label="close" tabIndex={-1} onClick={() => void leave()} ref={backdrop} />
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panel}>
        <span className="sheet__grabber" aria-hidden />
        <div className="sheet__head">
          {head ?? <h2 className="sheet__title">{title}</h2>}
          <button className="sheet__done" onClick={() => void leave()} aria-label="done" title="done">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Switch({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: () => void; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} className={`switch${on ? " is-on" : ""}`} onClick={onChange} disabled={disabled}>
      <span />
    </button>
  );
}

/** A to do's options: its name, priority, today, a reminder in this device's time, and delete. */
/** Which day a to do is for, in words. */
function whenLabel(todo: Todo) {
  if (!todo.is_today) return "no day set";
  if (isLater(todo)) return `saved for ${dayLabel(todo.today_on!)}`;
  return isOverdue(todo) ? `from ${dayLabel(todo.today_on!)}` : "in today";
}

/** One tap moves a to do to today, a later day, or no day. */
function WhenPicks({ todo, store, onPicked }: { todo: Todo; store: TodoStore; onPicked?: () => void }) {
  const day = !todo.is_today ? null : isOverdue(todo) ? "earlier" : isLater(todo) ? todo.today_on! : localDay();
  const picks = [
    { label: "today", day: localDay() },
    { label: "tomorrow", day: dayFromNow(1) },
    { label: "next week", day: dayFromNow(7) },
    { label: "in a month", day: dayFromNow(30) },
    { label: "no day", day: null },
  ];
  return (
    <>
      <div className="picks">
        {picks.map((p) => (
          <button
            key={p.label}
            type="button"
            className={`pick${p.day === day ? " is-on" : ""}`}
            aria-pressed={p.day === day}
            onClick={() => {
              if (p.day) store.saveForDay(todo.id, p.day);
              else store.updateTodo(todo.id, { is_today: false });
              onPicked?.();
            }}
          >
            {p.label}
          </button>
        ))}
      </div>
      <label className="time-label">
        or pick a day
        <input
          type="date"
          className="time-input"
          min={localDay()}
          value={isLater(todo) ? todo.today_on! : ""}
          onChange={(e) => e.target.value >= localDay() && store.saveForDay(todo.id, e.target.value)}
        />
      </label>
    </>
  );
}

/** Just the day choices, opened from a row's calendar button. Closes once you pick one. */
function WhenSheet({ todo, store, close }: { todo: Todo; store: TodoStore; close: () => void }) {
  const leave = useRef(async () => close());
  return (
    <Sheet title="move to" close={close} leaveRef={leave}>
      <div className="group group--pad">
        <p className="sheet__status">{todo.title}</p>
        <WhenPicks todo={todo} store={store} onPicked={() => void leave.current()} />
      </div>
    </Sheet>
  );
}

function TodoSheet({ todo, store, close }: { todo: Todo; store: TodoStore; close: () => void }) {
  const [draft, setDraft] = useState(toLocalInput(todo.remind_at));
  const leave = useRef(async () => close());

  function setReminder(date: Date) {
    setDraft(toLocalInput(date.toISOString()));
    store.updateTodo(todo.id, { remind_at: date.toISOString() });
    // The first reminder also asks to turn notifications on, if this device can get them.
    if (pushSupported && Notification.permission === "default") void subscribe().catch(() => {});
  }

  const now = new Date();
  const upcoming = !!todo.remind_at && Date.parse(todo.remind_at) > now.getTime();
  const inAnHour = new Date(Math.ceil((now.getTime() + 3_600_000) / 300_000) * 300_000);
  const evening = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9);
  const picks = [
    { label: "in an hour", date: inAnHour },
    ...(now.getHours() < 17 ? [{ label: "this evening", date: evening }] : []),
    { label: "tomorrow 9a", date: tomorrow },
  ];

  return (
    <Sheet title="to do" close={close} leaveRef={leave}>
      <div className="group group--field">
        <TitleInput
          multiline
          className="field-input"
          value={todo.title}
          placeholder="to do"
          onCommit={(title) => (title ? store.updateTodo(todo.id, { title }) : store.deleteTodo(todo.id))}
        />
      </div>
      {store.sections.length > 1 && (
        <div className="group group--pad">
          <p className="sheet__status">section</p>
          <div className="picks">
            {store.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`chip${s.id === todo.section_id ? " is-on" : ""}`}
                aria-pressed={s.id === todo.section_id}
                style={{ "--tint": TINTS[s.tint] } as CSSProperties}
                onClick={() => s.id !== todo.section_id && store.moveTodo(todo.id, s.id)}
              >
                {s.title}
              </button>
            ))}
          </div>
        </div>
      )}
      <div className="group">
        <div className="group__row">
          <span>priority</span>
          <Switch on={todo.is_priority} label="priority" onChange={() => store.updateTodo(todo.id, { is_priority: !todo.is_priority })} />
        </div>
        {!store.hasTodayOn && (
          <div className="group__row">
            <span>show in today</span>
            <Switch on={todo.is_today} label="show in today" onChange={() => store.updateTodo(todo.id, { is_today: !todo.is_today })} />
          </div>
        )}
      </div>
      {store.hasTodayOn && (
        <div className="group group--pad">
          <p className="sheet__status">{whenLabel(todo)}</p>
          <WhenPicks todo={todo} store={store} />
        </div>
      )}
      <div className="group group--pad">
        <p className="sheet__status">{upcoming ? `reminder set for ${reminderLabel(todo.remind_at!)}` : "no reminder set"}</p>
        <div className="picks">
          {picks.map((p) => (
            <button key={p.label} type="button" className="pick" onClick={() => setReminder(p.date)}>
              {p.label}
            </button>
          ))}
        </div>
        <label className="time-label">
          or pick a date and time
          <input
            type="datetime-local"
            className="time-input"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (e.target.value) setReminder(new Date(e.target.value));
            }}
          />
        </label>
        {todo.remind_at && (
          <button type="button" className="text-btn text-btn--start" onClick={() => { setDraft(""); store.updateTodo(todo.id, { remind_at: null }); }}>
            remove reminder
          </button>
        )}
      </div>
      <button className="group group__action group__action--danger" onClick={() => void leave.current().then(() => store.deleteTodo(todo.id))}>
        delete to do
      </button>
    </Sheet>
  );
}

const LAST_SECTION = "sprig-add-section";

/**
 * The header's +: one place to add either a to do (into any section, for any day) or a new section.
 * A to do stays open for adding a few in a row; a section closes once it's made.
 */
function AddSheet({
  store,
  close,
  startToday = false,
  startSection,
}: {
  store: TodoStore;
  close: () => void;
  startToday?: boolean;
  startSection?: string;
}) {
  const [kind, setKind] = useState<"todo" | "section">("todo");
  const [title, setTitle] = useState("");
  const [sectionId, setSectionId] = useState(() => {
    if (startSection) return startSection;
    let last: string | null = null;
    try {
      last = localStorage.getItem(LAST_SECTION);
    } catch {}
    return store.sections.some((s) => s.id === last) ? last! : store.sections[0]?.id ?? "";
  });
  const [day, setDay] = useState<string | null>(() => (startToday && store.hasTodayOn ? localDay() : null));
  const [addedCount, setAddedCount] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const [tint, setTint] = useState<Tint>(() => TINT_NAMES.find((t) => !store.sections.some((s) => s.tint === t)) ?? "sage");
  const [added, setAdded] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const leave = useRef(async () => close());
  const noSections = store.sections.length === 0;
  const mode = noSections ? "section" : kind;
  const days = [
    { label: "no day", day: null },
    { label: "today", day: localDay() },
    { label: "tomorrow", day: dayFromNow(1) },
    { label: "next week", day: dayFromNow(7) },
  ];

  function submit() {
    const text = title.trim();
    if (!text) return input.current?.focus();
    if (mode === "section") {
      store.addSection(text, tint);
      void leave.current();
      return;
    }
    store.addTodo(sectionId, text, !!day, day ?? localDay());
    try {
      localStorage.setItem(LAST_SECTION, sectionId);
    } catch {}
    const where = store.sections.find((s) => s.id === sectionId)?.title;
    setAdded(`added to ${where}${day ? `, ${day === localDay() ? "today" : dayLabel(day)}` : ""}`);
    setTitle("");
    setAddedCount((n) => n + 1);
    // A soft slide, so it's clear the box is fresh for the next one.
    if (!calm()) field.current?.animate([{ opacity: 0.3, transform: "translateX(-12px)" }, { opacity: 1, transform: "none" }], { duration: 320, easing: EASE });
    input.current?.focus();
  }

  return (
    <Sheet
      title="add"
      close={close}
      leaveRef={leave}
      head={
        noSections ? undefined : (
          <div className="segments segments--head" role="group" aria-label="what to add">
            {(["todo", "section"] as const).map((k) => (
              <button
                key={k}
                type="button"
                className={`segments__item${k === kind ? " is-on" : ""}`}
                aria-pressed={k === kind}
                onClick={() => {
                  setKind(k);
                  setAdded(null);
                  input.current?.focus();
                }}
              >
                {k === "todo" ? "to do" : "section"}
              </button>
            ))}
          </div>
        )
      }
    >
      <form
        className="add-sheet"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <div className="group group--field" ref={field}>
          <input
            ref={input}
            className="field-input"
            value={title}
            placeholder={mode === "todo" ? "what needs doing?" : "section name"}
            aria-label={mode === "todo" ? "to do" : "section name"}
            enterKeyHint="done"
            autoFocus
            onChange={(e) => {
              setTitle(e.target.value.toLowerCase());
              setAdded(null);
            }}
          />
        </div>

        {mode === "todo" ? (
          <div className="group group--pad">
            <p className="sheet__status">which section?</p>
            <div className="picks">
              {store.sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className={`chip${s.id === sectionId ? " is-on" : ""}`}
                  aria-pressed={s.id === sectionId}
                  style={{ "--tint": TINTS[s.tint] } as CSSProperties}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setSectionId(s.id)}
                >
                  {s.title}
                </button>
              ))}
            </div>
            {store.hasTodayOn && (
              <>
                <p className="sheet__status">when?</p>
                <div className="picks">
                  {days.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      className={`pick${d.day === day ? " is-on" : ""}`}
                      aria-pressed={d.day === day}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setDay(d.day)}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
                <label className="time-label">
                  or pick a day
                  <input
                    type="date"
                    className="time-input"
                    min={localDay()}
                    value={day && !days.some((d) => d.day === day) ? day : ""}
                    onChange={(e) => e.target.value >= localDay() && setDay(e.target.value)}
                  />
                </label>
              </>
            )}
          </div>
        ) : (
          <div className="group group--pad swatches">
            {TINT_NAMES.map((t) => (
              <button
                key={t}
                type="button"
                className={`swatch${t === tint ? " is-on" : ""}`}
                style={{ "--tint": TINTS[t] } as CSSProperties}
                aria-label={`color ${t}`}
                aria-pressed={t === tint}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setTint(t)}
              />
            ))}
          </div>
        )}

        <button type="submit" className="primary add-sheet__go">
          {mode === "todo" ? "add to do" : "add section"}
        </button>
        <p className="add-sheet__added" role="status">
          {added && <span key={addedCount}>{added}</span>}
        </p>
      </form>
    </Sheet>
  );
}

function SectionSheet({ section, isNew, store, close }: { section: Section; isNew: boolean; store: TodoStore; close: () => void }) {
  const todos = store.todos.filter((t) => t.section_id === section.id);
  const leave = useRef(async () => close());

  return (
    <Sheet title="section" close={close} leaveRef={leave}>
      <div className="group group--field">
        <TitleInput
          className="field-input"
          value={section.title}
          placeholder="section name"
          autoFocus={isNew}
          onCommit={(title) => store.updateSection(section.id, { title: title || "untitled" })}
        />
      </div>
      <div className="group group--pad swatches">
        {TINT_NAMES.map((t) => (
          <button
            key={t}
            className={`swatch${t === section.tint ? " is-on" : ""}`}
            style={{ "--tint": TINTS[t] } as CSSProperties}
            aria-label={`color ${t}`}
            aria-pressed={t === section.tint}
            onClick={() => store.updateSection(section.id, { tint: t })}
          />
        ))}
      </div>
      <div className="group">
        <button className="group__action" disabled={!todos.some((t) => t.is_done)} onClick={() => store.clearCompleted(section.id)}>
          clear completed
        </button>
        <button
          className="group__action group__action--danger"
          onClick={() => {
            if (window.confirm(`delete "${section.title}" and its ${todos.length} to dos?`)) {
              void leave.current().then(() => store.deleteSection(section.id));
            }
          }}
        >
          delete section
        </button>
      </div>
    </Sheet>
  );
}

/** What's stopping this device from showing notifications, if anything. The Mac app handles its own. */
function deviceProblem(): string | null {
  if (inMacApp || isEmbed) return null;
  if (needsHomeScreen) return "add sprig to your home screen to get this on this phone.";
  if (!pushSupported) return "this browser can't show notifications.";
  if (Notification.permission !== "granted") return "notifications are off on this device. you can turn them on in account.";
  return null;
}

const DAILY_PICKS = ["17:00", "20:00", "22:00"];
const DEFAULT_DAILY = "20:00";

function clockLabel(time: string) {
  const [h, m] = time.split(":").map(Number);
  return shortTime(h, m);
}

/** A daily notification at a chosen time, only when today still has open to dos. */
function DailySheet({ time, save, close }: { time: string | null; save: (t: string | null) => void; close: () => void }) {
  const [draft, setDraft] = useState(time ?? "");
  const problem = deviceProblem();

  function set(value: string) {
    setDraft(value);
    if (!value) return;
    save(value);
    if (pushSupported && Notification.permission === "default") void subscribe().catch(() => {});
  }

  return (
    <Sheet title="daily notification" close={close}>
      <div className="group">
        <div className="group__row group__row--tall">
          <span className="sheet__status">{time ? `on, every day at ${clockLabel(time)}` : "off"}</span>
          <Switch
            on={!!time}
            label="daily notification"
            onChange={() => {
              if (time) {
                save(null);
                setDraft("");
              } else {
                set(DEFAULT_DAILY);
              }
            }}
          />
        </div>
        {time && (
          <>
            <div className="segments" role="group" aria-label="quick times">
              {DAILY_PICKS.map((t) => (
                <button key={t} type="button" className={`segments__item${t === time ? " is-on" : ""}`} aria-pressed={t === time} onClick={() => set(t)}>
                  {clockLabel(t)}
                </button>
              ))}
            </div>
            <label className="group__row">
              other time
              <input type="time" className="time-input time-input--small" value={draft} onChange={(e) => set(e.target.value)} />
            </label>
          </>
        )}
      </div>
      <p className="sheet__note">only sends if today has to dos left.</p>
      {problem && <p className="sheet__note sheet__note--warn">{problem}</p>}
    </Sheet>
  );
}

function AccountSheet({ email, close }: { email: string; close: () => void }) {
  return (
    <Sheet title="account" close={close}>
      <div className="group">
        <div className="group__row">
          <span>email</span>
          <span className="muted group__value">{email}</span>
        </div>
        <NotifyRow />
        <SoundRow />
      </div>
      <button className="group group__action group__action--danger" onClick={signOut}>sign out</button>
    </Sheet>
  );
}

/** A soft tick when checking things off, remembered on this device. */
function SoundRow() {
  const [on, setOn] = useState(soundOn);
  return (
    <div className="group__row">
      <span>sound when checking off</span>
      <Switch
        on={on}
        label="sound when checking off"
        onChange={() => {
          setSoundOn(!on);
          setOn(!on);
          if (!on) tick();
        }}
      />
    </div>
  );
}

/** Turns reminder notifications on or off for this phone or browser. The Mac app handles its own. */
function NotifyRow() {
  const [state, setState] = useState<"off" | "on" | "busy" | "denied">("off");

  useEffect(() => {
    if (!pushSupported) return;
    void isSubscribed().then((on) => setState(on ? "on" : Notification.permission === "denied" ? "denied" : "off"));
  }, []);

  if (inMacApp) return null;
  if (!pushSupported) {
    return needsHomeScreen ? (
      <div className="group__row">
        <span className="muted">add sprig to your home screen for reminders</span>
      </div>
    ) : null;
  }

  async function toggle() {
    const was = state;
    setState("busy");
    try {
      if (was === "on") {
        await unsubscribe();
        setState("off");
      } else {
        setState((await subscribe()) === "on" ? "on" : "denied");
      }
    } catch {
      setState(was);
    }
  }

  return (
    <div className="group__row">
      <span>{state === "denied" ? "reminders blocked in settings" : "reminders on this device"}</span>
      <Switch on={state === "on"} label="reminders on this device" onChange={toggle} disabled={state === "busy" || state === "denied"} />
    </div>
  );
}

// ---------- adding

/**
 * Adding straight to today (or, from the future card, to a later day): type the to do, then pick which section it belongs to.
 * The section chips appear as you type; Return adds it only when there's a single section.
 */
function TodayAdd({ store, onClose, future = false }: { store: TodoStore; onClose: () => void; future?: boolean }) {
  const [draft, setDraft] = useState("");
  const [day, setDay] = useState(() => dayFromNow(7));
  const prompt = future ? "add something for later" : "add something for today";
  const [nudge, setNudge] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const typing = draft.trim().length > 0;

  function add(sectionId: string) {
    store.addTodo(sectionId, draft, true, future && day > localDay() ? day : localDay());
    setDraft("");
    inputRef.current?.focus();
  }

  return (
    <div className="add">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!typing) return;
          if (store.sections.length === 1) add(store.sections[0].id);
          else setNudge((n) => n + 1); // asks you to pick a section
        }}
      >
        <input
          ref={inputRef}
          className="add__input"
          value={draft}
          placeholder={prompt}
          aria-label={prompt}
          enterKeyHint="next"
          autoFocus
          onChange={(e) => setDraft(e.target.value.toLowerCase())}
          onBlur={() => !typing && onClose()}
          onKeyDown={(e) => e.key === "Escape" && onClose()}
        />
      </form>
      {typing && (
        <div className="add__pick" key={nudge} data-nudge={nudge > 0 || undefined}>
          {future && (
            <label className="add__day">
              <span className="muted">which day?</span>
              <input type="date" className="time-input time-input--small" min={dayFromNow(1)} value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
            </label>
          )}
          <span className="muted">which section?</span>
          {store.sections.map((s) => (
            <button
              key={s.id}
              type="button"
              className="chip"
              style={{ "--tint": TINTS[s.tint] } as CSSProperties}
              // Keep the text box focused so the keyboard stays up on phones.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => add(s.id)}
            >
              {s.title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The add field, opened from a card's + button. It stays open for adding several in a row and tucks away once you leave it empty. */
function AddRow({ placeholder, onAdd, onClose }: { placeholder: string; onAdd: (title: string) => void; onClose: () => void }) {
  const [draft, setDraft] = useState("");
  return (
    <form
      className="add"
      onSubmit={(e) => {
        e.preventDefault();
        if (!draft.trim()) return onClose();
        onAdd(draft);
        setDraft("");
      }}
    >
      <input
        className="add__input"
        value={draft}
        placeholder={placeholder}
        aria-label={placeholder}
        enterKeyHint="done"
        autoFocus
        onChange={(e) => setDraft(e.target.value.toLowerCase())}
        onBlur={() => !draft.trim() && onClose()}
        onKeyDown={(e) => e.key === "Escape" && onClose()}
      />
    </form>
  );
}

// The portfolio's own domain isn't live yet, so the credit links to its Vercel address.
// Switch to https://jackays.dev once that domain is connected.
const PORTFOLIO_URL = "https://jmarie-dev-ochre.vercel.app";

function Credit() {
  return (
    <a className="credit" href={PORTFOLIO_URL} target="_blank" rel="noopener noreferrer">
      <LeafMark size={15} /> grown by <strong>jackays.dev</strong>
    </a>
  );
}

/** Today's weekday, lowercase. Rechecks when you come back to the app, so it rolls over after midnight. */
function useWeekday() {
  const read = () => new Date().toLocaleDateString(undefined, { weekday: "long" }).toLowerCase();
  const [weekday, setWeekday] = useState(read);
  useEffect(() => {
    const refresh = () => setWeekday(read());
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return weekday;
}

/** Your name in the heading. Click it to change it; it's saved on your account,
 * so it follows you to every device and shows in the browser tab. */
function NameInput({ name }: { name: string }) {
  const [draft, setDraft] = useState(name);
  const [error, setError] = useState(false);
  useEffect(() => setDraft(name), [name]);

  async function save() {
    const next = draft.trim().toLowerCase();
    if (next === name) return setDraft(name);
    const { error } = await supabase.auth.updateUser({ data: { name: next } });
    setError(Boolean(error));
    if (error) setDraft(name);
  }

  return (
    <input
      className={`name-input${error ? " has-error" : ""}`}
      value={draft}
      placeholder="your name"
      aria-label="your name"
      title={error ? "couldn't save your name, try again" : "click to change your name"}
      size={Math.max(draft.length, "your name".length * (draft ? 0 : 1), 1)}
      enterKeyHint="done"
      onChange={(e) => setDraft(e.target.value.toLowerCase())}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
    />
  );
}

/** An inline editable title: keeps a local draft while typing and saves on Enter or when you leave the field. */
function TitleInput({
  value,
  onCommit,
  className,
  placeholder,
  autoFocus,
  multiline = false,
}: {
  value: string;
  onCommit: (v: string) => void;
  className?: string;
  placeholder?: string;
  autoFocus?: boolean;
  /** Wrap long text onto more lines, growing to fit (Return still saves). */
  multiline?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  // Follow changes from other devices, unless you're mid-edit.
  useEffect(() => {
    if (!editing.current) setDraft(value);
  }, [value]);

  useEffect(() => {
    if (autoFocus) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [autoFocus]);

  // Grow the text box to fit its lines, and again whenever the row changes width.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!multiline || !el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [multiline, draft]);

  const commit = () => {
    editing.current = false;
    const next = draft.replace(/\s+/g, " ").trim().toLowerCase();
    if (next !== value) onCommit(next);
    else setDraft(value);
  };

  const props = {
    ref,
    className,
    value: draft,
    placeholder,
    enterKeyHint: "done" as const,
    onFocus: () => (editing.current = true),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setDraft(e.target.value.toLowerCase()),
    onBlur: commit,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === "Enter") {
        e.preventDefault(); // a to do is one line of thought: Return saves instead of adding a line break
        e.currentTarget.blur();
      }
      if (e.key === "Escape") {
        setDraft(value);
        editing.current = false;
        requestAnimationFrame(() => ref.current?.blur());
      }
    },
  };

  return multiline ? <textarea {...props} rows={1} /> : <input {...props} />;
}

/** A small popover menu that closes on outside click or Escape. */
function Menu({
  button,
  label,
  className = "menu__button",
  children,
}: {
  button: ReactNode | ((open: boolean) => ReactNode);
  label: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="menu" ref={ref}>
      <button type="button" className={className} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {typeof button === "function" ? button(open) : button}
      </button>
      {open && <div className="menu__panel">{children(() => setOpen(false))}</div>}
    </div>
  );
}

// ---------- confetti: hearts, stars and sparkles that pop out of the checkbox

const PIECES = Array.from({ length: 12 }, (_, i) => {
  const angle = (i / 12) * Math.PI * 2 + (i % 2 ? -0.1 : 0.15);
  const dist = i % 3 === 0 ? 34 : 24;
  const colors = [...Object.values(TINTS), "#8a8f99"];
  return {
    glyph: ["♥", "★", "✦", "●"][i % 4],
    color: colors[(i * 3) % colors.length],
    style: {
      "--dx": `${Math.cos(angle) * dist}px`,
      "--dy": `${Math.sin(angle) * dist}px`,
      "--rot": `${i % 2 ? -160 : 140}deg`,
      fontSize: i % 4 === 0 ? 10 : 8,
    } as CSSProperties,
  };
});

function Confetti() {
  return (
    <span className="confetti" aria-hidden>
      {PIECES.map((p, i) => (
        <span key={i} style={{ ...p.style, color: p.color }}>{p.glyph}</span>
      ))}
    </span>
  );
}

/** A soft note once everything in today is checked off, worded for the time of day. */
function TodayClear() {
  const hour = new Date().getHours();
  const message =
    hour >= 5 && hour < 12
      ? "today's list is already done. nice start. anything else on your mind, or keep the morning easy?"
      : hour >= 12 && hour < 17
        ? "everything for today is done. room for one more thing, or time for a little break?"
        : hour >= 17 && hour < 21
          ? "today is all done. you did enough. go enjoy your evening."
          : "all done for today. rest well tonight.";
  return (
    <div className="today-clear" role="status">
      <span className="today-clear__sprout"><LeafMark size={22} /></span>
      <div className="today-clear__text">
        <span>{message}</span>
      </div>
    </div>
  );
}

// ---------- brand

/** The sprig mark: a two-leaf sprout. */
export function LeafMark({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <path d="M16 27V15.5" stroke="#6a9a80" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M16 17C16 11.5 12 8 6.5 8C6.5 13.5 10.5 17 16 17Z" fill="#6a9a80" />
      <path d="M16 14.5C16 9 20 5.5 25.5 5.5C25.5 11 21.5 14.5 16 14.5Z" fill="#6a9a80" />
    </svg>
  );
}

/** The sprig logo and wordmark. Large on the sign-in screen, small above the list. */
function Brand({ large = false, grown }: { large?: boolean; grown?: number }) {
  if (large) {
    return (
      <div className="brand brand--large">
        <LeafMark size={96} />
        <h1 className="brand__word">sprig</h1>
      </div>
    );
  }
  const label = grown === undefined ? undefined : grown === 0 ? "nothing checked off yet today" : `${grown} checked off today`;
  return (
    <div className="brand" title={label}>
      {grown === undefined ? <LeafMark size={24} /> : <GrowingSprout done={grown} />}
      <span className="brand__word">sprig</span>
      {label && <span className="sr-only">, {label}</span>}
    </div>
  );
}

/**
 * The sprout in the header grows through the day as you check things off: a seedling at first, two leaves
 * after the first one, a third leaf after three, and a little bloom after six. It starts over each morning.
 */
function GrowingSprout({ done }: { done: number }) {
  const stage = done >= 6 ? 3 : done >= 3 ? 2 : done >= 1 ? 1 : 0;
  return (
    <svg className={`sprout sprout--${stage}`} width={24} height={24} viewBox="0 0 32 32" fill="none" aria-hidden>
      <path className="sprout__stem" d="M16 27V12" stroke="#6a9a80" strokeWidth="2.4" strokeLinecap="round" />
      <path className="sprout__leaf sprout__leaf--left" d="M16 21C16 16.5 12.5 13.5 7.5 13.5C7.5 18 11 21 16 21Z" fill="#6a9a80" />
      <path className="sprout__leaf sprout__leaf--right" d="M16 17C16 11.5 20 8 25.5 8C25.5 13.5 21.5 17 16 17Z" fill="#6a9a80" />
      <path className="sprout__leaf sprout__leaf--top" d="M16 13C16 9.5 13.5 6.5 9.5 6C9.5 9.5 12 12.5 16 13Z" fill="#8bb39c" />
      <circle className="sprout__bloom" cx="16" cy="9" r="3.2" fill="#f8b994" />
    </svg>
  );
}

// ---------- icons: all one soft green, from --icon

const svg = { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true } as const;

function PlusIcon({ size = 20 }: { size?: number }) {
  return <svg {...svg} width={size} height={size} strokeWidth={2}><path d="M12 5v14M5 12h14" /></svg>;
}
function CheckIcon() {
  return <svg {...svg} width={14} height={14} strokeWidth={3.4}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
}
function XIcon({ size = 14 }: { size?: number }) {
  return <svg {...svg} width={size} height={size} strokeWidth={2}><path d="M6 6l12 12M18 6 6 18" /></svg>;
}
function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="head-btn" aria-label={label} title={label} onClick={onClick}>
      <PlusIcon />
    </button>
  );
}
function BellIcon({ on, size = 15 }: { on?: boolean; size?: number }) {
  return (
    <svg {...svg} width={size} height={size}>
      <path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 8 2.5 8h-17S6 15 6 9Z" fill={on ? "currentColor" : "none"} />
      <path d="M10.3 20.5a1.9 1.9 0 0 0 3.4 0" />
    </svg>
  );
}
function TrashIcon() {
  return (
    <svg {...svg} width={17} height={17}>
      <path d="M4 7h16M10 7V4.5h4V7M6.5 7l1 12.5h9l1-12.5M10.2 10.5v5.5M13.8 10.5v5.5" />
    </svg>
  );
}
function DotsGridIcon() {
  return (
    <svg {...svg} width={22} height={22} fill="currentColor" stroke="none">
      <circle cx="7.5" cy="7.5" r="2.4" /><circle cx="16.5" cy="7.5" r="2.4" /><circle cx="7.5" cy="16.5" r="2.4" /><circle cx="16.5" cy="16.5" r="2.4" />
    </svg>
  );
}
function NotebookIcon({ size = 22 }: { size?: number }) {
  return (
    <svg {...svg} width={size} height={size}>
      <path d="M7 3.5h11a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" />
      <path d="M9 3.5v17M12.5 8.5h4M12.5 12h4" />
    </svg>
  );
}
function PersonIcon() {
  return (
    <svg {...svg} width={22} height={22}>
      <circle cx="12" cy="12" r="9.5" /><circle cx="12" cy="10" r="3" />
      <path d="M6.5 18.5c1.2-2.6 3.2-3.8 5.5-3.8s4.3 1.2 5.5 3.8" />
    </svg>
  );
}
function FlagIcon({ filled }: { filled?: boolean }) {
  return (
    <svg {...svg}>
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" fill={filled ? "currentColor" : "none"} />
    </svg>
  );
}
function CalendarIcon({ size = 16 }: { size?: number }) {
  return (
    <svg {...svg} width={size} height={size} style={{ flex: "none", color: "var(--icon)" }}>
      <rect x="4" y="5.5" width="16" height="14.5" rx="3" />
      <path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4" />
    </svg>
  );
}

function SunIcon({ filled, size = 16 }: { filled?: boolean; size?: number }) {
  return (
    <svg {...svg} width={size} height={size}>
      <circle cx="12" cy="12" r="4" fill={filled ? "currentColor" : "none"} />
      <path d="M12 2.5v2M12 19.5v2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M2.5 12h2M19.5 12h2M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
    </svg>
  );
}
