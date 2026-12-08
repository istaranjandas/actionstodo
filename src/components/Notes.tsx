// Notes: a small paper note box on every task (shown once the task is opened), and the Notes page that
// gathers every task's note with free notes of your own. Task notes live on the task (Task.note);
// free notes live in modules/notes.ts. Both save as you type.
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import { ArrowLeft, ArrowRight, BookOpen, Maximize2, Minimize2, Plus, Search, Trash2, X } from 'lucide-react';
import { formatShortDate } from '../modules/dateUtils';
import { setTaskNote } from '../modules/store';
import { addNote, deleteNote, discardIfEmpty, getNotes, restoreNote, updateNote } from '../modules/notes';
import { pushToast } from '../modules/toasts';
import { LampGlyph, time12, toMinutes } from './LanternPath';
import type { Note, Task } from '../types';

// Which note fills the screen in focus mode: a task's note, or a free note
export type FocusTarget = { kind: 'task' | 'free'; id: string };

// Lets any note box open the Notes page, or one note in focus mode, without threading callbacks through every list
export const NotesNavContext = createContext<{ openNotes: () => void; openFocus: (target: FocusTarget) => void }>({
  openNotes: () => undefined,
  openFocus: () => undefined
});

/** The maximize key on a note: opens it alone, full screen. */
function FocusButton({ target, label }: { target: FocusTarget; label: string }) {
  const { openFocus } = useContext(NotesNavContext);
  return (
    <button
      type="button"
      className="nt-focus-btn"
      aria-label={`Focus on ${label}`}
      title="Focus on this note"
      data-sfx="open"
      // Keep the caret in the note: blurring first would drop an empty new note before it opens
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => openFocus(target)}
    >
      <Maximize2 size={14} strokeWidth={2.2} aria-hidden="true" />
    </button>
  );
}

const SAVE_DELAY_MS = 600;
const SLIP_MIN = 300;
const SLIP_GAP = 22;

// Roughly how tall a slip will be: its lines at about 34 characters each, plus the tag and the foot
function estimateSlipHeight(text: string): number {
  const lines = text.split(/\r?\n/).reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / 34)), 0);
  return 96 + lines * 25;
}

export function editedLabel(at: number, now = Date.now()): string {
  const mins = Math.floor((now - at) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  return new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------- The writing surface ----------

interface NoteFieldProps {
  value: string;
  onSave: (text: string) => void;
  placeholder: string;
  label: string;
  autoFocus?: boolean;
  // Shown in the foot while nothing is being saved
  idleMeta?: string;
  actions?: ReactNode;
  onBlurred?: (text: string) => void;
  // Esc does this instead of just leaving the box (focus mode closes)
  onEscape?: () => void;
  // Live text, for a word count
  onDraft?: (text: string) => void;
}

/** A textarea that grows with its text and saves a moment after typing stops (and on blur). */
function NoteField({ value, onSave, placeholder, label, autoFocus, idleMeta, actions, onBlurred, onEscape, onDraft }: NoteFieldProps) {
  const [draft, setDraft] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const ref = useRef<HTMLTextAreaElement>(null);
  const timer = useRef<number | undefined>(undefined);
  const latest = useRef({ draft, value, onSave });
  latest.current = { draft, value, onSave };

  // Edits from elsewhere (the Notes page, another device) flow in while this box is not being typed in
  useEffect(() => {
    if (!isFocused) setDraft(value);
  }, [value, isFocused]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft]);

  useEffect(() => {
    if (autoFocus) ref.current?.focus({ preventScroll: false });
  }, [autoFocus]);

  const flush = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const { draft: text, value: saved, onSave: save } = latest.current;
    if (text !== saved) save(text);
  };

  // Leaving (closing the task, switching pages) never loses the last few keystrokes
  useEffect(() => () => {
    if (timer.current !== undefined) flush();
  }, []);

  const meta = status === 'saving' ? 'Saving…' : status === 'saved' ? 'Saved' : idleMeta ?? '';

  return (
    <>
      <textarea
        ref={ref}
        className="nt-text"
        rows={1}
        value={draft}
        placeholder={placeholder}
        aria-label={label}
        spellCheck
        onFocus={() => setIsFocused(true)}
        onChange={(e) => {
          setDraft(e.target.value);
          onDraft?.(e.target.value);
          setStatus('saving');
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            flush();
            setStatus('saved');
          }, SAVE_DELAY_MS);
        }}
        onBlur={() => {
          if (timer.current !== undefined) {
            flush();
            setStatus('saved');
          }
          setIsFocused(false);
          onBlurred?.(latest.current.draft);
        }}
        onKeyDown={(e) => {
          // Keys typed into a note never reach the row or the page around it
          e.stopPropagation();
          if (e.key === 'Escape') {
            if (onEscape) {
              flush();
              onEscape();
            } else e.currentTarget.blur();
          }
        }}
      />
      <div className="nt-foot">
        <span className="nt-meta" aria-live="polite">{meta}</span>
        {actions}
      </div>
    </>
  );
}

// ---------- The note box on a task ----------

/** The paper slip that unfolds under an opened task. */
export function TaskNoteSlip({ task, inSheet = false }: { task: Task; inSheet?: boolean }) {
  const { openNotes } = useContext(NotesNavContext);
  return (
    <div className={`nt-slip ${inSheet ? 'is-sheet' : ''}`} onClick={(e) => e.stopPropagation()}>
      <NoteField
        value={task.note ?? ''}
        onSave={(text) => void setTaskNote(task.id, text)}
        placeholder="Add a note…"
        label={`Note for “${task.text}”`}
        idleMeta={task.note && task.noteUpdatedAt ? `Edited ${editedLabel(task.noteUpdatedAt)}` : ''}
        actions={
          <span className="nb-actions">
            <FocusButton target={{ kind: 'task', id: task.id }} label={`the note for “${task.text}”`} />
            <button type="button" className="nt-link" data-sfx="open" onClick={openNotes}>
              Open in Notes
              <ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" />
            </button>
          </span>
        }
      />
    </div>
  );
}

// ---------- The Notes page ----------

type NoteFilter = 'all' | 'tasks' | 'journal';

interface Entry {
  key: string;
  kind: 'task' | 'free';
  id: string;
  text: string;
  updatedAt: number;
  task?: Task;
}

interface NotesPageProps {
  tasks: Task[];
  isOpen: boolean;
  variant: 'desk' | 'phone';
  onBack: () => void;
  onGoToTask: (task: Task) => void;
  // The profile key, for the phone's app bar
  profile?: ReactNode;
}

function taskWhen(task: Task): string {
  const day = task.date ? formatShortDate(task.date) : 'No date';
  const time = task.startTime ? ` · ${time12(toMinutes(task.startTime))}` : '';
  return `${day}${time}${task.completed ? ' · lit' : ''}`;
}

export function NotesPage({ tasks, isOpen, variant, onBack, onGoToTask, profile }: NotesPageProps) {
  const [filter, setFilter] = useState<NoteFilter>('all');
  const [search, setSearch] = useState('');
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const freeNotes = getNotes();
  const gridRef = useRef<HTMLDivElement>(null);
  const [columnCount, setColumnCount] = useState(4);

  useLayoutEffect(() => {
    const el = gridRef.current;
    if (!el || variant === 'phone') return;
    const measure = () => setColumnCount(Math.max(1, Math.floor((el.clientWidth + SLIP_GAP) / (SLIP_MIN + SLIP_GAP))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [variant]);

  const entries = useMemo<Entry[]>(() => {
    const fromTasks: Entry[] = tasks
      .filter(t => t.note && t.note.trim())
      .map(t => ({ key: `t:${t.id}`, kind: 'task', id: t.id, text: t.note!, updatedAt: t.noteUpdatedAt ?? t.createdAt, task: t }));
    const free: Entry[] = freeNotes.map(n => ({ key: `n:${n.id}`, kind: 'free', id: n.id, text: n.text, updatedAt: n.updatedAt }));
    return [...fromTasks, ...free];
  }, [tasks, freeNotes]);

  // Newest edit first, fixed while the page is open so a slip never jumps away while you type in it.
  // New slips (a new note) join at the top; the order resets each time the page opens.
  const order = useRef<string[]>([]);
  const wasOpen = useRef(false);
  if (isOpen && !wasOpen.current) order.current = [];
  wasOpen.current = isOpen;
  const byKey = new Map(entries.map(e => [e.key, e]));
  const known = order.current.filter(k => byKey.has(k));
  const knownSet = new Set(known);
  const fresh = entries.filter(e => !knownSet.has(e.key)).sort((a, b) => b.updatedAt - a.updatedAt).map(e => e.key);
  order.current = [...fresh, ...known];
  const ordered = order.current.map(k => byKey.get(k)!);

  const taskCount = entries.filter(e => e.kind === 'task').length;
  const freeCount = entries.length - taskCount;
  const needle = search.trim().toLowerCase();
  const shown = ordered.filter(e =>
    (filter === 'all' || (filter === 'tasks') === (e.kind === 'task')) &&
    (!needle || e.text.toLowerCase().includes(needle) || (e.task?.text.toLowerCase().includes(needle) ?? false))
  );

  const newNote = () => {
    setSearch('');
    if (filter === 'tasks') setFilter('all');
    setFocusKey(`n:${addNote()}`);
  };

  const remove = (entry: Entry) => {
    if (entry.kind === 'free') {
      const note = deleteNote(entry.id);
      if (note && note.text.trim()) {
        pushToast({ message: 'Note deleted', tone: 'neutral', actionLabel: 'Undo', onAction: () => restoreNote(note) });
      }
    } else if (entry.task) {
      const { id, note } = entry.task;
      void setTaskNote(id, '');
      pushToast({ message: 'Note removed from the task', detail: entry.task.text, tone: 'neutral', actionLabel: 'Undo', onAction: () => void setTaskNote(id, note ?? '') });
    }
  };

  const chips: [NoteFilter, string, number][] = [['all', 'All', entries.length], ['tasks', 'On tasks', taskCount], ['journal', 'Journal', freeCount]];

  const toolbar = (
    <>
      <label className="nb-search">
        <Search size={16} strokeWidth={2} aria-hidden="true" />
        <input
          type="search"
          value={search}
          placeholder="Search notes"
          aria-label="Search notes"
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              if (search) setSearch('');
              else e.currentTarget.blur();
            }
          }}
        />
        {search && (
          <button type="button" className="nb-search-clear" aria-label="Clear search" data-sfx="close" onClick={() => setSearch('')}>
            <X size={14} strokeWidth={2.2} aria-hidden="true" />
          </button>
        )}
      </label>
    </>
  );

  const chipRow = (
    <div className="nb-chips" role="radiogroup" aria-label="Show">
      {chips.map(([key, label, count]) => (
        <button key={key} type="button" role="radio" aria-checked={filter === key} className={`nb-chip ${filter === key ? 'is-on' : ''}`} data-sfx="select" onClick={() => setFilter(key)}>
          {label} <em>{count}</em>
        </button>
      ))}
    </div>
  );

  // Each slip joins the shortest column, estimated from its text, so short notes fill in beside long ones
  const columns: (Entry | 'draft')[][] = Array.from({ length: variant === 'phone' ? 1 : columnCount }, () => []);
  const heights = columns.map(() => 0);
  const place = (item: Entry | 'draft', height: number) => {
    const i = heights.indexOf(Math.min(...heights));
    columns[i].push(item);
    heights[i] += height + 24;
  };
  shown.forEach(entry => place(entry, estimateSlipHeight(entry.text)));
  if (!needle && filter !== 'tasks' && variant === 'desk') place('draft', 120);

  const cards = (
    <div className="nb-grid" ref={gridRef}>
      {columns.map((col, i) => (
        <div className="nb-col" key={i}>
          {col.map(item => item === 'draft' ? (
            <button key="draft" type="button" className="nb-card nb-draft" data-sfx="open" onClick={newNote}>
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              New note
            </button>
          ) : (
            <NoteCard
              key={item.key}
              entry={item}
              autoFocus={focusKey === item.key}
              onGoToTask={onGoToTask}
              onRemove={() => remove(item)}
            />
          ))}
        </div>
      ))}
    </div>
  );

  const empty = shown.length === 0 && (
    <p className="nb-empty">
      {needle
        ? `Nothing matches “${search.trim()}”.`
        : filter === 'tasks'
          ? 'No task has a note yet. Open a task and write in its note box.'
          : entries.length === 0
            ? 'No notes yet. Start one with New note, or open a task and write in its note box.'
            : 'No journal notes yet. Start one with New note.'}
    </p>
  );

  if (variant === 'phone') {
    return (
      <div className="phone-app lp-app is-all is-notes">
        <div className="phone-screen is-pushed" key="notes">
          <header className="phone-appbar">
            <button type="button" className="phone-icon-btn" aria-label="Back to today" title="Back (Esc)" data-sfx="close" onClick={onBack}>
              <ArrowLeft size={22} strokeWidth={2} aria-hidden="true" />
            </button>
            <div className="phone-appbar-copy">
              <h1 className="phone-title">Notes</h1>
            </div>
            {profile}
          </header>
          <div className="phone-body nb-phone">
            {toolbar}
            {chipRow}
            {cards}
            {empty}
          </div>
          <button type="button" className="nb-fab" data-sfx="open" onClick={newNote}>
            <Plus size={18} strokeWidth={2.4} aria-hidden="true" />
            New note
          </button>
        </div>
      </div>
    );
  }

  return (
    <section className="nb" aria-label="Notes" aria-hidden={!isOpen} inert={!isOpen}>
      <header className="bd-head nb-head">
        <button type="button" className="bd-back" title="Back to today (N)" data-sfx="close" onClick={onBack}>
          <ArrowLeft size={16} strokeWidth={2.2} aria-hidden="true" />
          Back to today
          <kbd className="kbd">N</kbd>
        </button>
        <h2 className="bd-title">Notes</h2>
        <p className="bd-tally">
          <b>{taskCount}</b> on tasks · <b className="is-lit">{freeCount}</b> journal
        </p>
        {toolbar}
        <button type="button" className="nb-new" data-sfx="open" onClick={newNote}>
          <Plus size={16} strokeWidth={2.4} aria-hidden="true" />
          New note
        </button>
      </header>
      {chipRow}
      <div className="nb-scroll">
        {cards}
        {empty}
      </div>
    </section>
  );
}

function NoteCard({ entry, autoFocus, onGoToTask, onRemove }: { entry: Entry; autoFocus: boolean; onGoToTask: (task: Task) => void; onRemove: () => void }) {
  const task = entry.task;
  const isFree = entry.kind === 'free';
  const created = !isFree ? null : getNotes().find(n => n.id === entry.id)?.createdAt ?? entry.updatedAt;
  const when = task ? taskWhen(task) : created ? formatShortDate(new Date(created).toLocaleDateString('en-CA')) : '';

  return (
    <article className={`nb-card ${isFree ? 'is-free' : 'is-task'} ${task?.completed ? 'is-done' : ''}`}>
      <span className="nb-tape" aria-hidden="true" />
      <div className="nb-tag">
        {task ? (
          <button type="button" className="nb-tag-task" title="Go to this task" data-sfx="open" onClick={() => onGoToTask(task)}>
            <span className="nb-lamp"><LampGlyph /></span>
            <span className="nb-tag-name">{task.text}</span>
          </button>
        ) : (
          <span className="nb-tag-journal">
            <BookOpen size={13} strokeWidth={2.2} aria-hidden="true" />
            Journal
          </span>
        )}
        <span className="nb-when">{when}</span>
        <FocusButton target={{ kind: entry.kind, id: entry.id }} label={task ? `the note for “${task.text}”` : 'this note'} />
      </div>
      <NoteField
        value={entry.text}
        onSave={(text) => (isFree ? updateNote(entry.id, text) : void setTaskNote(entry.id, text))}
        onBlurred={(text) => {
          // An empty new note left behind goes, unless it just moved into focus mode to be written there
          if (isFree && !text.trim()) requestAnimationFrame(() => {
            if (!document.querySelector('.nf')) discardIfEmpty(entry.id);
          });
        }}
        placeholder={isFree ? 'Write anything…' : 'Add a note…'}
        label={task ? `Note for “${task.text}”` : 'Journal note'}
        autoFocus={autoFocus}
        idleMeta={`Edited ${editedLabel(entry.updatedAt)}`}
        actions={
          <span className="nb-actions">
            {task && (
              <button type="button" className="nt-link" data-sfx="open" onClick={() => onGoToTask(task)}>
                Go to task
                <ArrowRight size={13} strokeWidth={2.2} aria-hidden="true" />
              </button>
            )}
            <button type="button" className="nb-del" aria-label={isFree ? 'Delete note' : 'Remove note from task'} title={isFree ? 'Delete note' : 'Remove note'} data-sfx="remove" onClick={onRemove}>
              <Trash2 size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          </span>
        }
      />
    </article>
  );
}

// ---------- Focus mode: one note, the whole screen ----------

function countWords(text: string): number {
  const words = text.trim().match(/\S+/g);
  return words ? words.length : 0;
}

/**
 * One note alone on a large sheet of paper, everything else dimmed away. On a computer it also asks the
 * browser for full screen; leaving full screen (Esc) leaves focus mode too.
 */
export function NoteFocus({ target, tasks, notes, onClose, onGoToTask }: { target: FocusTarget | null; tasks: Task[]; notes: Note[]; onClose: () => void; onGoToTask: (task: Task) => void }) {
  const task = target?.kind === 'task' ? tasks.find(t => t.id === target.id) ?? null : null;
  const note = target?.kind === 'free' ? notes.find(n => n.id === target.id) ?? null : null;
  const exists = Boolean(task || note);
  const text = task ? task.note ?? '' : note?.text ?? '';
  const [words, setWords] = useState(() => countWords(text));
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => setWords(countWords(text)), [target?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The note it shows was deleted elsewhere (or a new note was left empty): nothing to focus on
  useEffect(() => {
    if (target && !exists) onClose();
  }, [target, exists, onClose]);

  // Full screen on devices with a real keyboard; phones keep their own chrome
  useEffect(() => {
    if (!target) return;
    const root = document.documentElement;
    const wantsFullscreen = !window.matchMedia('(pointer: coarse)').matches && typeof root.requestFullscreen === 'function';
    if (wantsFullscreen && !document.fullscreenElement) void root.requestFullscreen().catch(() => undefined);
    let entered = false;
    const onChange = () => {
      if (document.fullscreenElement) entered = true;
      else if (entered) closeRef.current();
    };
    document.addEventListener('fullscreenchange', onChange);
    // Shortcuts for the page behind stay asleep; Esc leaves focus mode
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
      } else if (!(event.target instanceof Element && event.target.closest('.nf'))) {
        event.stopPropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      window.removeEventListener('keydown', onKey, true);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [target]);

  if (!target || !exists) return null;

  const isFree = target.kind === 'free';
  const created = note?.createdAt;
  const when = task ? taskWhen(task) : created ? `Started ${formatShortDate(new Date(created).toLocaleDateString('en-CA'))}` : '';
  const edited = task ? task.noteUpdatedAt : note?.updatedAt;

  return createPortal(
    <div className="lp-app nf" role="dialog" aria-modal="true" aria-label={task ? `Note for ${task.text}` : 'Journal note'}>
      <div className="nf-glow" aria-hidden="true" />
      <div className="nf-col">
        <header className="nf-head">
          {task ? (
            <button type="button" className="nf-tag nb-tag-task" title="Go to this task" data-sfx="open" onClick={() => { onClose(); onGoToTask(task); }}>
              <span className="nb-lamp"><LampGlyph /></span>
              <span className="nb-tag-name">{task.text}</span>
            </button>
          ) : (
            <span className="nf-tag nb-tag-journal">
              <BookOpen size={14} strokeWidth={2.2} aria-hidden="true" />
              Journal
            </span>
          )}
          <span className="nf-when">{when}</span>
          <button type="button" className="nf-exit" title="Leave focus (Esc)" data-sfx="close" onClick={onClose}>
            <Minimize2 size={16} strokeWidth={2.2} aria-hidden="true" />
            Exit focus
            <kbd className="kbd">Esc</kbd>
          </button>
        </header>
        <div className="nf-sheet">
          <NoteField
            key={`${target.kind}:${target.id}`}
            value={text}
            onSave={(next) => (isFree ? updateNote(target.id, next) : void setTaskNote(target.id, next))}
            onBlurred={(next) => {
              if (isFree && !next.trim()) discardIfEmpty(target.id);
            }}
            onEscape={onClose}
            onDraft={(next) => setWords(countWords(next))}
            placeholder={isFree ? 'Write anything…' : 'Add a note…'}
            label={task ? `Note for “${task.text}”` : 'Journal note'}
            autoFocus
            idleMeta={edited ? `Edited ${editedLabel(edited)}` : ''}
            actions={<span className="nf-words">{words === 1 ? '1 word' : `${words} words`}</span>}
          />
        </div>
      </div>
    </div>,
    document.body
  );
}
