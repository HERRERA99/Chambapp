import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MAX_SUBTRACTIONS,
  remainingMinutes,
  sumDurations,
} from '../src/features/calculators/calculators.model.ts';

test('adds every subtraction row before subtracting it from the starting duration', () => {
  const total = sumDurations([
    { hours: '1', minutes: '30' },
    { hours: '2', minutes: '15' },
  ]);
  assert.equal(total, 225);
  // A working day of 8 h minus 3 h 45 min leaves 4 h 15 min.
  assert.equal(remainingMinutes(8 * 60, total!), 255);
  assert.equal(sumDurations([{ hours: '1', minutes: '45' }]), 105);
  // More than the starting duration: negative, never wrapped like a clock.
  assert.equal(
    remainingMinutes(
      60,
      sumDurations([
        { hours: '0', minutes: '45' },
        { hours: '1', minutes: '0' },
      ])!,
    ),
    -45,
  );
});

test('any invalid or empty row, no rows or too many rows give no total', () => {
  assert.equal(
    sumDurations([
      { hours: '1', minutes: '30' },
      { hours: '', minutes: '10' },
    ]),
    null,
  );
  assert.equal(sumDurations([{ hours: '1', minutes: '60' }]), null);
  assert.equal(sumDurations([]), null);
  const many = Array.from({ length: MAX_SUBTRACTIONS + 1 }, () => ({ hours: '0', minutes: '1' }));
  assert.equal(sumDurations(many), null);
  assert.equal(sumDurations(many.slice(0, MAX_SUBTRACTIONS)), MAX_SUBTRACTIONS);
});
