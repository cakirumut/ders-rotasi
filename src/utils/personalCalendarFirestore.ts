import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import {
  OperationType,
  extractFirebaseErrorCode,
  handleFirestoreError,
} from './firestoreErrors';
import {
  MAX_CALENDAR_EVENTS,
  sanitizePersonalCalendarEvent,
  type PersonalCalendarEvent,
} from './personalCalendar';

function isOfflineReadFailure(error: unknown): boolean {
  const code = extractFirebaseErrorCode(error);
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('failed to get document because the client is offline')
  );
}

/**
 * Loads up to 250 independent personal calendar events for the signed-in user.
 * Enforces `where('ownerUid', '==', uid)` to satisfy hardened Firestore list rules.
 */
export async function loadUserCalendarEvents(
  uid: string,
  source: 'default' | 'server' = 'server'
): Promise<PersonalCalendarEvent[]> {
  const path = `users/${uid}/calendarEvents`;
  const eventsQuery = query(
    collection(db, 'users', uid, 'calendarEvents'),
    where('ownerUid', '==', uid),
    limit(MAX_CALENDAR_EVENTS)
  );

  try {
    const snap =
      source === 'server'
        ? await getDocsFromServer(eventsQuery).catch((err) => {
            if (isOfflineReadFailure(err)) return getDocs(eventsQuery);
            throw err;
          })
        : await getDocs(eventsQuery);

    const parsed: PersonalCalendarEvent[] = [];
    for (const d of snap.docs) {
      const data = d.data() as Record<string, unknown>;
      const event = sanitizePersonalCalendarEvent({ ...data, id: d.id });
      if (event) {
        parsed.push(event);
      }
    }

    parsed.sort((a, b) => a.date.localeCompare(b.date));
    return parsed.slice(0, MAX_CALENDAR_EVENTS);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createUserCalendarEvent(
  uid: string,
  event: PersonalCalendarEvent
): Promise<void> {
  const safe = sanitizePersonalCalendarEvent(event);
  if (!safe) {
    throw new Error('Geçersiz takvim etkinliği.');
  }

  const path = `users/${uid}/calendarEvents/${safe.id}`;
  const ref = doc(db, 'users', uid, 'calendarEvents', safe.id);
  const ts = serverTimestamp();

  const payload = {
    id: safe.id,
    ownerUid: uid,
    title: safe.title,
    date: safe.date,
    endDate: safe.endDate ?? null,
    time: safe.time ?? null,
    category: safe.category,
    note: safe.note ?? null,
    recurrence: safe.recurrence,
    completed: safe.completed,
    completedDates: safe.completedDates ?? [],
    createdAt: safe.createdAt,
    serverCreatedAt: ts,
    updatedAt: ts,
  };

  try {
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateUserCalendarEvent(
  uid: string,
  event: PersonalCalendarEvent
): Promise<void> {
  const safe = sanitizePersonalCalendarEvent(event);
  if (!safe) {
    throw new Error('Geçersiz takvim etkinliği.');
  }

  const path = `users/${uid}/calendarEvents/${safe.id}`;
  const ref = doc(db, 'users', uid, 'calendarEvents', safe.id);

  const payload = {
    title: safe.title,
    date: safe.date,
    endDate: safe.endDate ?? null,
    time: safe.time ?? null,
    category: safe.category,
    note: safe.note ?? null,
    recurrence: safe.recurrence,
    completed: safe.completed,
    completedDates: safe.completedDates ?? [],
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUserCalendarEvent(uid: string, eventId: string): Promise<void> {
  const path = `users/${uid}/calendarEvents/${eventId}`;
  const ref = doc(db, 'users', uid, 'calendarEvents', eventId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
