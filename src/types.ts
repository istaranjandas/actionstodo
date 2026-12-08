import type { User } from 'firebase/auth';

// A series is anchored by one master task. Occurrences reference it through seriesId;
// repeat itself only ever lives on the master, so generated days never start their own series.
export type RepeatRule = 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Task {
  id: string;
  text: string;
  date: string;
  startTime: string;
  endTime: string;
  completed: boolean;
  createdAt: number;
  uid?: string;
  /** Set on the series master. */
  repeat?: RepeatRule;
  /** Inclusive last day of the series (local ISO date). */
  repeatUntil?: string;
  /** Master-only: the last day already materialised, so generation stays idempotent. */
  repeatGeneratedThrough?: string;
  /** The master task id shared by every occurrence, including the master. */
  seriesId?: string;
  /** True on generated days; false/absent on the master and one-off tasks. */
  isOccurrence?: boolean;
  /** The task's own note. Each day of a series keeps its own; it never flows to other days. */
  note?: string;
  /** When the note was last edited (ms), for sorting the Notes page. */
  noteUpdatedAt?: number;
}

/** A free note on the Notes page, not tied to any task. */
export interface Note {
  id: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  uid?: string;
}

export type ViewName = 'all' | 'today' | 'this-week' | 'upcoming' | 'completed';

export type Theme = 'light' | 'dark';

export interface AppState {
  tasks: Task[];
  currentUser: User | null;
  currentView: ViewName;
  specificDateFilter: string | null;
  selectedAddDate: string;
  selectedAddStart: string;
  selectedAddEnd: string;
  unsubscribeFirestore: (() => void) | null;
}

export type TimePopoverContext = { type: 'quick' } | { type: 'task'; taskId: string };
