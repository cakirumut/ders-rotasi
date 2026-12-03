import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_CATEGORIES } from '../types/study';
import { detectCourseCategory } from './categoryDetector';

const categories = [...DEFAULT_CATEGORIES];

test('detectCourseCategory matches standard Turkish and English playlist subjects', () => {
  assert.equal(detectCourseCategory('AYT Fizik Kampı 2026', 'VIP Fizik', categories), 'Fen Bilimleri');
  assert.equal(detectCourseCategory('React & TypeScript Dersleri', 'Frontend', categories), 'Yazılım');
  assert.equal(detectCourseCategory('TYT Matematik Problemler', 'Rehber', categories), 'Matematik');
  assert.equal(detectCourseCategory('YDS İngilizce Kelime ve Gramer', 'Hoca', categories), 'Yabancı Dil');
  assert.equal(detectCourseCategory('KPSS Tarih Genel Tekrar', 'Akademi', categories), 'Tarih / Edebiyat');
});

test('detectCourseCategory avoids false substring matches and falls back to Genel', () => {
  assert.equal(detectCourseCategory('Otomatik Format ve Sunum Teknikleri', 'Genel Kanal', categories), 'Genel');
  assert.equal(detectCourseCategory('Verimlilik İpuçları', 'Kişisel Gelişim', categories), 'Genel');
});

test('detectCourseCategory matches custom user categories and sample video titles', () => {
  const customCategories = [...categories, 'KPSS', 'Blender 3D'];
  assert.equal(detectCourseCategory('Sınav Hazırlık Kampı', 'Kanal', customCategories, ['KPSS Vatandaşlık 1']), 'KPSS');
  assert.equal(detectCourseCategory('Yeni Başlayanlar İçin 2026', 'Stüdyo', customCategories, ['Blender 3D Modelleme']), 'Blender 3D');
});
