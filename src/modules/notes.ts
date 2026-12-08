// Free notes for the Notes page: notes of your own that belong to no task.
// Signed out they live on this device. Signed in they sync as a `notes` map (id -> note) inside the
// user's own profile document, users/{uid}, which the existing security rules already let its owner write.
// Task notes are not here: they live on the task itself (Task.note) and sync with it.
import type { User } from 'firebase/auth';
import { db, deleteField, doc, onSnapshot, setDoc, updateDoc } from '../firebase';
import { notifyStore, state } from './store';
import { pushToast } from './toasts';
import type { Note } from '../types';

export const NOTES_KEY = 'actionstodo_notes_v1';

let notes: Note[] = loadNotes();
let unsubscribe: (() => void) | null = null;
// Notes that exist here but not (yet) in the cloud: a fresh empty draft, or a signed-out note being
// migrated. A cloud snapshot keeps them instead of dropping them mid-typing.
const localOnlyIds = new Set<string>();
let lastCloud: Note[] | null = null;
let failureShownAt = 0;

function loadNotes(): Note[] {
  try {
    const raw = JSON.parse(localStorage.getItem(NOTES_KEY) || '[]');
    // An empty draft left by a reload is not a note
    return Array.isArray(raw) ? raw.filter((n: Note) => n && typeof n.id === 'string' && typeof n.text === 'string' && n.text.trim()) : [];
  } catch {
    return [];
  }
}

function saveLocal(): void {
  try {
    localStorage.setItem(NOTES_KEY, JSON.stringify(notes.filter(n => n.text.trim())));
  } catch {
    // Storage can be blocked; notes still hold for this visit
  }
}

function commit(next: Note[]): void {
  notes = next;
  saveLocal();
  notifyStore();
}

export function getNotes(): Note[] {
  return notes;
}

function reportFailure(retry?: () => void): void {
  // One notice per burst: a note saves as you type, so a broken connection must not stack toasts
  if (Date.now() - failureShownAt < 8000) return;
  failureShownAt = Date.now();
  pushToast({
    message: 'Couldn’t save your note to the cloud',
    detail: 'It is kept on this device for now',
    tone: 'danger',
    ...(retry ? { actionLabel: 'Retry', onAction: retry } : {})
  });
}

function writeCloud(note: Note): void {
  const uid = state.currentUser?.uid;
  if (!uid || (note.uid && note.uid !== uid) || !note.text.trim()) return;
  // A merge touches only this note's entry in the map
  setDoc(doc(db, 'users', uid), { notes: { [note.id]: cloudShape(note) } }, { merge: true })
    .then(() => localOnlyIds.delete(note.id))
    .catch(err => {
      console.error('Note save failed:', err);
      reportFailure(() => writeCloud(note));
    });
}

type CloudNote = Pick<Note, 'text' | 'createdAt' | 'updatedAt'>;

const cloudShape = (note: Note): CloudNote => ({ text: note.text, createdAt: note.createdAt, updatedAt: note.updatedAt });

function newNoteId(): string {
  return `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/** A new, empty note at the top of the page. It stays local until it has some text. */
export function addNote(text = ''): string {
  const now = Date.now();
  const note: Note = { id: newNoteId(), text, createdAt: now, updatedAt: now, uid: state.currentUser?.uid };
  localOnlyIds.add(note.id);
  commit([note, ...notes]);
  writeCloud(note);
  return note.id;
}

export function updateNote(id: string, text: string): void {
  const current = notes.find(n => n.id === id);
  if (!current || current.text === text) return;
  const next: Note = { ...current, text, updatedAt: Date.now() };
  commit(notes.map(n => (n.id === id ? next : n)));
  writeCloud(next);
}

/** Remove a note; returns it so an Undo can put it back. */
export function deleteNote(id: string): Note | null {
  const note = notes.find(n => n.id === id) ?? null;
  if (!note) return null;
  commit(notes.filter(n => n.id !== id));
  localOnlyIds.delete(id);
  const uid = state.currentUser?.uid;
  if (uid && note.text.trim()) {
    updateDoc(doc(db, 'users', uid), { [`notes.${id}`]: deleteField() }).catch(err => {
      console.error('Note delete failed:', err);
      reportFailure();
    });
  }
  return note;
}

/** A draft left empty is dropped quietly: nothing to undo, nothing in the cloud. */
export function discardIfEmpty(id: string): void {
  const note = notes.find(n => n.id === id);
  if (note && !note.text.trim()) deleteNote(id);
}

export function restoreNote(note: Note): void {
  if (notes.some(n => n.id === note.id)) return;
  const next = { ...note, uid: note.uid ?? state.currentUser?.uid };
  commit([next, ...notes]);
  writeCloud(next);
}

function applyCloud(cloud: Note[]): void {
  lastCloud = cloud;
  const cloudIds = new Set(cloud.map(n => n.id));
  const keep = notes.filter(n => localOnlyIds.has(n.id) && !cloudIds.has(n.id));
  commit([...keep, ...cloud]);
}

export function initNotesSync(user: User): void {
  unsubscribe?.();
  lastCloud = null;

  // Notes written while signed out move into the account, keeping their ids
  const local = notes.filter(n => !n.uid && n.text.trim());
  if (local.length) {
    local.forEach(n => localOnlyIds.add(n.id));
    setDoc(doc(db, 'users', user.uid), { notes: Object.fromEntries(local.map(n => [n.id, cloudShape(n)])) }, { merge: true })
      .then(() => {
        local.forEach(n => localOnlyIds.delete(n.id));
        if (lastCloud) applyCloud(lastCloud);
      })
      // A rejected batch leaves them local; the next sign-in tries again
      .catch(err => console.error('Note migration failed:', err));
  }

  let hasServerSnapshot = false;
  unsubscribe = onSnapshot(doc(db, 'users', user.uid), { includeMetadataChanges: true }, snapshot => {
    // An offline reload's first cache-only answer can be empty; keep what is here until the server speaks
    if (snapshot.metadata.fromCache && !hasServerSnapshot) return;
    hasServerSnapshot = true;
    const map = (snapshot.data()?.notes ?? {}) as Record<string, CloudNote>;
    applyCloud(
      Object.entries(map)
        .filter(([, n]) => n && typeof n.text === 'string')
        .map(([id, n]) => ({ id, text: n.text, createdAt: n.createdAt ?? Date.now(), updatedAt: n.updatedAt ?? n.createdAt ?? Date.now(), uid: user.uid }))
    );
  }, err => {
    console.error('Notes sync error:', err);
    reportFailure();
  });
}

export function stopNotesSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  lastCloud = null;
  localOnlyIds.clear();
  // Only signed-out notes stay on this device; the account's notes go with it
  commit(loadNotes().filter(n => !n.uid));
}
