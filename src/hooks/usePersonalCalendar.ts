import { useCallback, useEffect, useRef, useState } from 'react';
import { formatFirestoreErrorTurkish } from '../utils/firestoreErrors';
import { getTodayIso } from '../utils/scheduler';
import {
  MAX_CALENDAR_EVENTS,
  createGuestSeedCalendarEvents,
  sanitizePersonalCalendarEvent,
  toggleEventCompletionForDate,
  type PersonalCalendarEvent,
} from '../utils/personalCalendar';
import {
  createUserCalendarEvent,
  deleteUserCalendarEvent,
  loadUserCalendarEvents,
  updateUserCalendarEvent,
} from '../utils/personalCalendarFirestore';

const GUEST_CALENDAR_STORAGE_KEY = 'dersrotasi.guest.calendarEvents.v1';

function readGuestCalendarEvents(): PersonalCalendarEvent[] {
  try {
    const raw = window.localStorage.getItem(GUEST_CALENDAR_STORAGE_KEY);
    if (raw === null) {
      const seeded = createGuestSeedCalendarEvents(getTodayIso());
      window.localStorage.setItem(GUEST_CALENDAR_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const clean = parsed
      .map((item) => sanitizePersonalCalendarEvent(item))
      .filter((item): item is PersonalCalendarEvent => item !== null);
    clean.sort((a, b) => a.date.localeCompare(b.date));
    return clean.slice(0, MAX_CALENDAR_EVENTS);
  } catch {
    return createGuestSeedCalendarEvents(getTodayIso());
  }
}

function writeGuestCalendarEvents(events: PersonalCalendarEvent[]): void {
  try {
    window.localStorage.setItem(
      GUEST_CALENDAR_STORAGE_KEY,
      JSON.stringify(events.slice(0, MAX_CALENDAR_EVENTS))
    );
  } catch {
    // Ignore storage errors
  }
}

export interface UsePersonalCalendarParams {
  uid: string | null;
  isGuest: boolean;
  enabled?: boolean;
  onFeedback?: (msg: string) => void;
}

export interface UsePersonalCalendarResult {
  events: PersonalCalendarEvent[];
  loading: boolean;
  error: string | null;
  addEvent: (event: PersonalCalendarEvent) => Promise<boolean>;
  updateEvent: (event: PersonalCalendarEvent) => Promise<boolean>;
  toggleComplete: (eventId: string, dateIso: string) => Promise<boolean>;
  deleteEvent: (eventId: string) => Promise<boolean>;
  reload: () => Promise<void>;
  clearError: () => void;
}

export function usePersonalCalendar({
  uid,
  isGuest,
  enabled = true,
  onFeedback,
}: UsePersonalCalendarParams): UsePersonalCalendarResult {
  const [events, setEvents] = useState<PersonalCalendarEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const eventsRef = useRef<PersonalCalendarEvent[]>(events);
  eventsRef.current = events;
  const loadSeqRef = useRef(0);

  const loadEvents = useCallback(async () => {
    const seq = ++loadSeqRef.current;

    if (uid) {
      if (!enabled) return;
      setLoading(true);
      setError(null);
      try {
        const list = await loadUserCalendarEvents(uid, 'server');
        if (seq !== loadSeqRef.current) return;
        setEvents(list);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setError(formatFirestoreErrorTurkish(err));
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
      return;
    }

    if (isGuest) {
      setError(null);
      setLoading(false);
      setEvents(readGuestCalendarEvents());
      return;
    }

    setEvents([]);
    setLoading(false);
    setError(null);
  }, [uid, isGuest, enabled]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const addEvent = useCallback(
    async (event: PersonalCalendarEvent): Promise<boolean> => {
      const safe = sanitizePersonalCalendarEvent(event);
      if (!safe) return false;

      if (eventsRef.current.length >= MAX_CALENDAR_EVENTS) {
        setError(`En fazla ${MAX_CALENDAR_EVENTS} etkinlik saklayabilirsin.`);
        return false;
      }

      const previous = eventsRef.current;
      const next = [...previous, safe].sort((a, b) => a.date.localeCompare(b.date));
      setEvents(next);
      setError(null);

      if (uid) {
        try {
          await createUserCalendarEvent(uid, safe);
          onFeedback?.(`"${safe.title}" eklendi.`);
          return true;
        } catch (err) {
          setEvents(previous);
          setError(formatFirestoreErrorTurkish(err));
          return false;
        }
      }

      if (isGuest) {
        writeGuestCalendarEvents(next);
        onFeedback?.(`"${safe.title}" eklendi.`);
        return true;
      }

      return true;
    },
    [uid, isGuest, onFeedback]
  );

  const updateEvent = useCallback(
    async (event: PersonalCalendarEvent): Promise<boolean> => {
      const safe = sanitizePersonalCalendarEvent(event);
      if (!safe) return false;

      const previous = eventsRef.current;
      const next = previous
        .map((item) => (item.id === safe.id ? safe : item))
        .sort((a, b) => a.date.localeCompare(b.date));
      setEvents(next);
      setError(null);

      if (uid) {
        try {
          await updateUserCalendarEvent(uid, safe);
          onFeedback?.(`"${safe.title}" güncellendi.`);
          return true;
        } catch (err) {
          setEvents(previous);
          setError(formatFirestoreErrorTurkish(err));
          return false;
        }
      }

      if (isGuest) {
        writeGuestCalendarEvents(next);
        onFeedback?.(`"${safe.title}" güncellendi.`);
        return true;
      }

      return true;
    },
    [uid, isGuest, onFeedback]
  );

  const toggleComplete = useCallback(
    async (eventId: string, dateIso: string): Promise<boolean> => {
      const target = eventsRef.current.find((item) => item.id === eventId);
      if (!target) return false;

      const updated = toggleEventCompletionForDate(target, dateIso);
      const previous = eventsRef.current;
      const next = previous.map((item) => (item.id === eventId ? updated : item));
      setEvents(next);
      setError(null);

      if (uid) {
        try {
          await updateUserCalendarEvent(uid, updated);
          return true;
        } catch (err) {
          setEvents(previous);
          setError(formatFirestoreErrorTurkish(err));
          return false;
        }
      }

      if (isGuest) {
        writeGuestCalendarEvents(next);
        return true;
      }

      return true;
    },
    [uid, isGuest]
  );

  const deleteEvent = useCallback(
    async (eventId: string): Promise<boolean> => {
      const previous = eventsRef.current;
      const next = previous.filter((item) => item.id !== eventId);
      setEvents(next);
      setError(null);

      if (uid) {
        try {
          await deleteUserCalendarEvent(uid, eventId);
          onFeedback?.('Etkinlik silindi.');
          return true;
        } catch (err) {
          setEvents(previous);
          setError(formatFirestoreErrorTurkish(err));
          return false;
        }
      }

      if (isGuest) {
        writeGuestCalendarEvents(next);
        onFeedback?.('Etkinlik silindi.');
        return true;
      }

      return true;
    },
    [uid, isGuest, onFeedback]
  );

  const clearError = useCallback(() => setError(null), []);

  return {
    events,
    loading,
    error,
    addEvent,
    updateEvent,
    toggleComplete,
    deleteEvent,
    reload: loadEvents,
    clearError,
  };
}
