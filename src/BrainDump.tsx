import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { calm, ended } from "./motion";
import { useBrainDumps } from "./useBrainDumps";
import { autoBullet, continueBullet, indentBullets, toggleBullets } from "./bullets";

/**
 * A panel for brain dumps, opened from the corner menu: it slides up on a phone and in from the side on
 * a wider screen. One clean page at a time, with a floating pill of tools at the bottom and a list of
 * every page under the "brain dump" title.
 */
export function BrainDump({ userId, open, onClose }: { userId: string; open: boolean; onClose: () => void }) {
  const store = useBrainDumps(userId);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const pagesRef = useRef<HTMLUListElement>(null);
  const [pagesOpen, setPagesOpen] = useState(false);
  const pagesOpenRef = useRef(false);
  pagesOpenRef.current = pagesOpen;
  const panelRef = useRef<HTMLElement>(null);

  const [pinnedId, setPinnedId] = useState<string | null>(() => readPin());
  const pinned = store.dumps.find((d) => d.id === pinnedId);
  const active = store.dumps.find((d) => d.id === activeId) ?? pinned ?? store.dumps[0];
  // The pinned page leads the list.
  const listed = pinned ? [pinned, ...store.dumps.filter((d) => d !== pinned)] : store.dumps;

  function togglePin(id: string) {
    const next = pinnedId === id ? null : id;
    setPinnedId(next);
    writePin(next);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // Escape closes the page list first, then the notebook.
      if (pagesOpenRef.current) setPagesOpen(false);
      else onClose();
    };
    document.addEventListener("keydown", onKey);
    // Keep the page behind from scrolling while the notebook is out.
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  useEffect(() => setConfirmingDelete(false), [active?.id]);

  // Closing the notebook also folds the page list away, and it always opens on the pinned page.
  useEffect(() => {
    if (!open) setPagesOpen(false);
    else if (pinnedId) setActiveId(pinnedId);
  }, [open, pinnedId]);

  /** Tearing out a page: it lifts away first, then goes. */
  function tearOut(id: string) {
    const el = pageRef.current;
    if (!el || calm()) return store.remove(id);
    const out = el.animate(
      [{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(14px) rotate(-1.5deg) scale(0.97)" }],
      { duration: 220, easing: "ease-in", fill: "forwards" },
    );
    void ended(out, 220).then(() => {
      store.remove(id);
      out.cancel();
    });
  }

  // While closed, the panel can't be tabbed into or read by screen readers.
  useEffect(() => {
    panelRef.current?.toggleAttribute("inert", !open);
  }, [open]);

  /** Saves an edit to the page body and puts the caret back where the edit says. */
  function applyEdit(edit: { value: string; start: number; end: number } | null) {
    if (!edit || !active) return false;
    store.update(active.id, { body: edit.value });
    requestAnimationFrame(() => bodyRef.current?.setSelectionRange(edit.start, edit.end));
    return true;
  }

  function onBodyKeyDown(e: ReactKeyboardEvent<HTMLTextAreaElement>) {
    const { value, selectionStart: start, selectionEnd: end } = e.currentTarget;
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      if (applyEdit(continueBullet(value, start, end))) e.preventDefault();
    } else if (e.key === "Tab") {
      if (applyEdit(indentBullets(value, start, end, e.shiftKey))) e.preventDefault();
    }
  }

  function addPage() {
    const id = store.add();
    setActiveId(id);
    requestAnimationFrame(() => bodyRef.current?.focus());
  }

  function pick(id: string) {
    setActiveId(id);
    setPagesOpen(false);
  }

  const ready = store.status === "ready";

  return (
    <>
      <div className={`dump-backdrop${open ? " is-open" : ""}`} onClick={onClose} aria-hidden />

      <aside ref={panelRef} id="brain-dump" className={`dump${open ? " is-open" : ""}`} aria-label="brain dump">
        <span className="sheet__grabber" aria-hidden />
        <div className="dump__top">
          <button
            className={`dump__switch${pagesOpen ? " is-open" : ""}`}
            onClick={() => setPagesOpen((v) => !v)}
            aria-expanded={pagesOpen}
            aria-controls="dump-pages"
            disabled={!ready || store.dumps.length === 0}
          >
            brain dump
            {store.dumps.length > 1 && <span className="dump__count">{store.dumps.length}</span>}
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M6 9l6 6 6-6" />
            </svg>
          </button>
          <button className="sheet__done" onClick={onClose} aria-label="done" title="done">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          </button>
        </div>

        {pagesOpen && ready && (
          <>
            <div className="dump__scrim" onClick={() => setPagesOpen(false)} aria-hidden />
            <ul id="dump-pages" className="dump__pages" ref={pagesRef}>
              {listed.map((d) => (
                <li key={d.id}>
                  <button className={`dump__pick${d.id === active?.id ? " is-active" : ""}`} onClick={() => pick(d.id)} aria-current={d.id === active?.id}>
                    <span className="dump__pick-title">
                      {d === pinned && <PinIcon filled size={12} />}
                      {d.title || "untitled"}
                      {d === pinned && <span className="sr-only">, pinned</span>}
                    </span>
                    <span className="dump__pick-line">{firstLine(d.body)}</span>
                  </button>
                </li>
              ))}
              <li>
                <button className="dump__pick dump__pick--new" onClick={() => { setPagesOpen(false); addPage(); }}>new page</button>
              </li>
            </ul>
          </>
        )}

        {store.status === "loading" && <p className="dump__note">opening your notebook…</p>}

        {store.status === "missing-table" && (
          <p className="dump__note">
            almost ready. run <code>supabase/brain-dumps.sql</code> in your supabase sql editor, then reopen this tab.
          </p>
        )}

        {store.status === "error" && <p className="dump__note dump__note--error">couldn't open the notebook: {store.error}</p>}

        {ready && !active && (
          <div className="dump__empty reveal">
            <p className="dump__note">a place to get everything out of your head.</p>
            <button className="primary dump__start" onClick={addPage}>start a page</button>
          </div>
        )}

        {ready && active && (
          /* keyed by page, so switching pages fades the new one in */
          <div className="dump__page" key={active.id} ref={pageRef}>
            <input
              className="dump__title"
              value={active.title}
              placeholder="untitled"
              aria-label="page title"
              onChange={(e) => store.update(active.id, { title: e.target.value })}
            />
            <textarea
              ref={bodyRef}
              className="dump__body"
              value={active.body}
              placeholder="start typing. it saves as you go."
              aria-label="brain dump"
              onChange={(e) => {
                const { value, selectionStart } = e.target;
                if (!applyEdit(autoBullet(value, selectionStart))) store.update(active.id, { body: value });
              }}
              onKeyDown={onBodyKeyDown}
            />
          </div>
        )}

        {store.error && ready && (
          <p className="dump__note dump__note--error">
            {store.error} <button className="text-btn" onClick={store.dismissError}>dismiss</button>
          </p>
        )}

        {ready && active && (
          <div className="dump__tools" role="toolbar" aria-label="page tools">
            {confirmingDelete ? (
              <span className="dump__confirm" key="confirm">
                tear out this page?
                <button className="text-btn dump__danger" onClick={() => tearOut(active.id)}>yes</button>
                <button className="text-btn" onClick={() => setConfirmingDelete(false)}>no</button>
              </span>
            ) : (
              <span className="dump__toolset" key="tools">
                <button
                  className="dump__tool"
                  // Keep focus (and the selection) in the page while clicking.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const el = bodyRef.current;
                    if (!el) return;
                    applyEdit(toggleBullets(el.value, el.selectionStart, el.selectionEnd));
                    el.focus();
                  }}
                  title="bullets"
                  aria-label="toggle bullets"
                >
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="5" cy="7" r="1.2" fill="currentColor" />
                    <circle cx="5" cy="12" r="1.2" fill="currentColor" />
                    <circle cx="5" cy="17" r="1.2" fill="currentColor" />
                    <path d="M10 7h10M10 12h10M10 17h10" />
                  </svg>
                </button>
                <button className="dump__tool" onClick={() => setPagesOpen((v) => !v)} title="pages" aria-label="all pages">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M8 4h9a2 2 0 0 1 2 2v12" />
                    <rect x="5" y="7" width="11" height="13" rx="2" />
                  </svg>
                </button>
                <button
                  className={`dump__tool${pinnedId === active.id ? " is-on" : ""}`}
                  onClick={() => togglePin(active.id)}
                  title={pinnedId === active.id ? "unpin page" : "pin page, so the brain dump opens here"}
                  aria-label={pinnedId === active.id ? "unpin page" : "pin page"}
                  aria-pressed={pinnedId === active.id}
                >
                  <PinIcon filled={pinnedId === active.id} size={18} />
                </button>
                <button className="dump__tool" onClick={addPage} title="new page" aria-label="new page">
                  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                    <path d="M12 5v14M5 12h14" />
                  </svg>
                </button>
                <button className="dump__tool" onClick={() => setConfirmingDelete(true)} title="tear out page" aria-label="tear out page">
                  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
                  </svg>
                </button>
              </span>
            )}
          </div>
        )}
      </aside>
    </>
  );
}

// The pinned page is remembered on this device.
const PIN_KEY = "sprig-pinned-dump";

function readPin() {
  try {
    return localStorage.getItem(PIN_KEY);
  } catch {
    return null;
  }
}

function writePin(id: string | null) {
  try {
    if (id) localStorage.setItem(PIN_KEY, id);
    else localStorage.removeItem(PIN_KEY);
  } catch {
    // Private browsing can block storage; the pin just won't stick.
  }
}

function PinIcon({ filled = false, size = 18 }: { filled?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9 4h6l-1 5 3 3v2H7v-2l3-3-1-5Z" />
      <path d="M12 14v6" fill="none" />
    </svg>
  );
}

/** The first line of a page, for the page list. */
function firstLine(body: string) {
  const line = body.split("\n").map((l) => l.replace(/^\s*[•\-*]\s*/, "").trim()).find(Boolean);
  return line ?? "empty page";
}
