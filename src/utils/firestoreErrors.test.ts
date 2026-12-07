import test from 'node:test';
import assert from 'node:assert/strict';
import { formatFirestoreErrorTurkish } from './firestoreErrors';

test('formatFirestoreErrorTurkish distinguishes online cloud unreachable vs offline on unavailable/network errors', () => {
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  try {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: true },
    });

    assert.equal(
      formatFirestoreErrorTurkish({ code: 'unavailable', message: 'Service unavailable' }),
      'Buluta şu an ulaşılamıyor; bağlantı kurulunca eşitlenecek.'
    );
    assert.equal(
      formatFirestoreErrorTurkish(new Error('Network error while contacting backend')),
      'Buluta şu an ulaşılamıyor; bağlantı kurulunca eşitlenecek.'
    );

    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false },
    });

    assert.equal(
      formatFirestoreErrorTurkish({ code: 'unavailable', message: 'Service unavailable' }),
      'Çevrimdışısın; bağlantı gelince eşitlenecek.'
    );
    assert.equal(
      formatFirestoreErrorTurkish(new Error('Network error while contacting backend')),
      'Çevrimdışısın; bağlantı gelince eşitlenecek.'
    );
  } finally {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      delete (globalThis as { navigator?: unknown }).navigator;
    }
  }
});
