import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decimalHours,
  formatClockDuration,
  parseDurationText,
  splitByPercentages,
} from '../src/features/calculators/calculators.model.ts';

test('durations can be typed as clock, hours and minutes, decimals or minutes', () => {
  const cases: [string, number | null][] = [
    ['1:45', 105],
    ['0:05', 5],
    ['1h45', 105],
    ['1 h 45 min', 105],
    ['2h', 120],
    ['2 horas', 120],
    ['1,75', 105],
    ['1.5h', 90],
    [',5', 30],
    ['105m', 105],
    ['45 min', 45],
    ['8', 480],
    ['  7:30  ', 450],
    ['', null],
    ['abc', null],
    ['1:75', null],
    ['1h75', null],
    ['-1', null],
    ['10000', null],
    ['.', null],
  ];
  for (const [text, minutes] of cases) assert.equal(parseDurationText(text), minutes, text);
});

test('clock and decimal formats of a duration', () => {
  assert.equal(formatClockDuration(425), '7:05');
  assert.equal(formatClockDuration(-90), '-1:30');
  assert.equal(decimalHours(425), 7.08);
  assert.equal(decimalHours(450), 7.5);
});

test('a split by percentages adds up to the covered share in whole minutes', () => {
  assert.deepEqual(splitByPercentages(480, [50, 30, 20]), [240, 144, 96]);
  const thirds = splitByPercentages(100, [100 / 3, 100 / 3, 100 / 3]);
  assert.equal(
    thirds.reduce((sum, value) => sum! + value!, 0),
    100,
  );
  assert.deepEqual(thirds, [34, 33, 33]);
  assert.deepEqual(splitByPercentages(480, [25, null]), [120, null]);
  assert.deepEqual(splitByPercentages(0, [50, 50]), [0, 0]);
});
