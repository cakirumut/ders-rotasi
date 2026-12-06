import assert from 'node:assert/strict';
import test from 'node:test';
import { buildStudySummary, computeManualCompletionMinutes } from './studyStats';

test('buildStudySummary builds continuous 7-day and 30-day windows with totals, averages, and streak', () => {
  const today = '2026-12-10';
  const dailyLog = {
    '2026-12-01': { minutes: 20, completedVideos: 1 }, // outside 7d window, inside 30d
    '2026-12-08': { minutes: 45, completedVideos: 2 },
    '2026-12-09': { minutes: 30, completedVideos: 1 },
    '2026-12-10': { minutes: 60, completedVideos: 2 },
  };

  const weekly = buildStudySummary(dailyLog, 7, today);
  assert.equal(weekly.days.length, 7);
  assert.equal(weekly.days[0].date, '2026-12-04');
  assert.equal(weekly.days[6].date, '2026-12-10');
  assert.equal(weekly.days[6].isToday, true);
  assert.equal(weekly.totalMinutes, 135);
  assert.equal(weekly.totalCompletedVideos, 5);
  assert.equal(weekly.activeDays, 3);
  assert.equal(weekly.avgMinutesPerDay, 19); // Math.round(135 / 7)
  assert.equal(weekly.avgActiveDayMinutes, 45);
  assert.equal(weekly.maxMinutes, 60);
  assert.equal(weekly.peakDay?.date, '2026-12-10');
  assert.equal(weekly.streakDays, 3);

  const monthly = buildStudySummary(dailyLog, 30, today);
  assert.equal(monthly.days.length, 30);
  assert.equal(monthly.days[0].date, '2026-11-11');
  assert.equal(monthly.totalMinutes, 155);
  assert.equal(monthly.totalCompletedVideos, 6);
  assert.equal(monthly.activeDays, 4);
});

test('computeManualCompletionMinutes respects playback speed and avoids double-counting already watched videos', () => {
  // 1800s video, 0 watched, 1.5x speed -> 1200s effective = 20 min
  assert.equal(computeManualCompletionMinutes(1800, 0, 1.5), 20);
  // Already watched 90% via player -> 0 extra minutes added on manual toggle
  assert.equal(computeManualCompletionMinutes(1800, 1650, 1), 0);
});
