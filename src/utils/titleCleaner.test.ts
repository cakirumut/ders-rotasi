import assert from 'node:assert/strict';
import test from 'node:test';
import { cleanPlaylistVideoTitles, stripSingleTitleDecorations } from './titleCleaner';

test('stripSingleTitleDecorations removes leading numbers, day labels, and hashtags', () => {
  assert.equal(
    stripSingleTitleDecorations('01. Temel Kavramlar ve Sayı Kümeleri'),
    'Temel Kavramlar ve Sayı Kümeleri'
  );
  assert.equal(
    stripSingleTitleDecorations('1. Gün | Üslü İfadeler (PDF) #tyt2026'),
    'Üslü İfadeler'
  );
  assert.equal(
    stripSingleTitleDecorations('Ders 4: İkinci Dereceden Denklemler - Rehber Matematik', {
      channel: 'Rehber Matematik',
    }),
    'İkinci Dereceden Denklemler'
  );
  assert.equal(
    stripSingleTitleDecorations('[12. Gün] 3) Paragrafta Anlam'),
    'Paragrafta Anlam'
  );
});

test('cleanPlaylistVideoTitles strips repeated course and instructor wrappers across playlist', () => {
  const raw = [
    '1) MEB - AGS Sözel Yetenek - Sözcüğün Anlam Özellikleri I - Öznur SAAT YILDIRIM',
    '2) MEB - AGS Sözel Yetenek - Sözcüğün Anlam Özellikleri II - Öznur SAAT YILDIRIM',
    '3) MEB - AGS Sözel Yetenek - Cümlede Anlam I - Öznur SAAT YILDIRIM',
    '4) MEB - AGS Sözel Yetenek - Paragrafta Yapı - Öznur SAAT YILDIRIM',
  ];

  const cleaned = cleanPlaylistVideoTitles(raw, {
    playlistTitle: 'MEB - AGS Sözel Yetenek',
    channel: 'Hoca Kafası',
  });

  assert.deepEqual(cleaned, [
    'Sözcüğün Anlam Özellikleri I',
    'Sözcüğün Anlam Özellikleri II',
    'Cümlede Anlam I',
    'Paragrafta Yapı',
  ]);
});

test('cleanPlaylistVideoTitles strips day wrappers while preserving numeric topic part suffixes', () => {
  const raw = [
    '1. Gün | Fonksiyonlar - 1 | 2026 TYT Matematik',
    '2. Gün | Fonksiyonlar - 2 | 2026 TYT Matematik',
    '3. Gün | Polinomlar - 1 | 2026 TYT Matematik',
  ];

  const cleaned = cleanPlaylistVideoTitles(raw);
  assert.deepEqual(cleaned, ['Fonksiyonlar - 1', 'Fonksiyonlar - 2', 'Polinomlar - 1']);
});

test('cleanPlaylistVideoTitles does not strip topic word when only part numbers remain', () => {
  const raw = ['Fonksiyonlar - 1', 'Fonksiyonlar - 2', 'Fonksiyonlar - 3'];
  const cleaned = cleanPlaylistVideoTitles(raw);
  assert.deepEqual(cleaned, ['Fonksiyonlar - 1', 'Fonksiyonlar - 2', 'Fonksiyonlar - 3']);
});
