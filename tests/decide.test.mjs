// Run from the project folder: node --test
// Tests the pure logic inside app/index.html (no browser, no dependencies).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const code = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('/* ---------- 5. UI'));
const { decide, buildPlan, buildPlanText, buildLetter } = new Function(code + '\nreturn { decide, buildPlan, buildPlanText, buildLetter };')();

const base = { weeks: 3, condition: 'recovering', note: 'yes', course: 'Statistics 101', daysToExam: 10, totalTopics: 12,
  missedTopics: 6, hoursPerDay: 3, topicNames: [], deferDays: 5, nextWeeks: 12, noteRequired: 'yes' };
const run = (change) => decide({ ...base, ...change });
const all = (r) => [...r.reasons, ...r.warnings].join(' ');

test('demo case 1: Defer, 24 h needed, 13.5 h available', () => {
  const r = run({});
  assert.equal(r.verdict, 'defer'); assert.equal(r.hoursNeeded, 24); assert.equal(r.hoursAvailable, 13.5);
});
test('demo case 2: Sit, 36 h available, day 1 is topic 1 for 4 h', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 4 }; const r = decide(inp);
  assert.equal(r.verdict, 'sit'); assert.equal(r.hoursAvailable, 36);
  assert.deepEqual(buildPlan(inp, r).days[0].items, [{ topic: 'Topic 1', index: 0, first: true, hours: 4,
    step: 'Read the slides and notes, then solve practice questions.' }]);
});
test('the plan uses the topic names and says what to do in each block', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 3, missedTopics: 2, topicNames: ['Regression'] };
  const days = buildPlan(inp, decide(inp)).days;
  assert.deepEqual(days[0].items, [{ topic: 'Regression', index: 0, first: true, hours: 3, step: 'Read the slides and notes, then start practice questions.' }]);
  assert.deepEqual(days[1].items, [
    { topic: 'Regression', index: 0, first: false, hours: 1, step: 'Solve practice questions.' },
    { topic: 'Topic 2', index: 1, first: true, hours: 2, step: 'Read the slides and notes.' }]);
});
test('one day left: no review day is promised', () => {
  const inp = { ...base, daysToExam: 1 }; const r = decide(inp);
  assert.doesNotMatch(all(r), /kept for review/);
  assert.equal(buildPlan(inp, r).days.length, 1);
});
test('the plan says honestly how many topics fit', () => {
  const plan = buildPlan(base, run({}));
  assert.equal(plan.fits, false); assert.equal(plan.covered, 3); // 13.5 h / 4 h per topic
});
test('copied plan has names, ticks and the start date', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 4, missedTopics: 1, daysToExam: 3, topicNames: ['Regression'] };
  assert.equal(buildPlanText(inp, decide(inp), new Set([1]), 'Thu, 17 Dec 2026'), [
    'Catch-up plan: Statistics 101 (exam in 3 days)', 'Day 1 = Thu, 17 Dec 2026', '',
    '[x] Day 1: Regression, 4 h: Read the slides and notes, then solve practice questions.',
    '[ ] Day 2: Practice questions on your weakest topics, or rest.',
    '[ ] Day 3: Review all topics and do a practice exam.'].join('\n'));
});
test('deadline passed: no verdict offers a deferral', () => {
  const sit = run({ condition: 'recovered', hoursPerDay: 4, deferDays: 0 });
  const borderline = run({ condition: 'recovered', daysToExam: 5, totalTopics: 8, missedTopics: 3, deferDays: 0 });
  const defer = run({ deferDays: 0 });
  assert.equal(sit.verdict, 'sit'); assert.equal(borderline.verdict, 'borderline'); assert.equal(defer.deadlinePassed, true);
  for (const r of [sit, borderline, defer]) {
    assert.equal(r.canDefer, false);
    assert.doesNotMatch(all(r), /\b0 days|If you defer|If you choose to defer/);
  }
  assert.match(all(borderline), /deadline has passed/);
});
test('a still-ill student is never pushed to sit', () => {
  const longWait = run({ condition: 'ill', daysToExam: 5, nextWeeks: 20 });
  assert.equal(longWait.verdict, 'defer');
  assert.doesNotMatch(all(longWait), /only defer if you must/);
  const borderline = run({ condition: 'ill', daysToExam: 21, missedTopics: 4, nextWeeks: 20 });
  assert.equal(borderline.verdict, 'borderline');
  assert.doesNotMatch(all(borderline), /only defer if you must/);
  const late = run({ condition: 'ill', daysToExam: 5, deferDays: 0 });
  assert.doesNotMatch(all(late), /only option/);
  assert.match(all(late), /contact your student office today/);
});
test('borderline with a long wait still warns about the cost', () => {
  const r = run({ condition: 'recovered', daysToExam: 5, totalTopics: 8, missedTopics: 3, nextWeeks: 20 });
  assert.equal(r.verdict, 'borderline'); assert.match(all(r), /only defer if you must/);
});
test('the letter keeps a visible placeholder until a name is typed', () => {
  assert.match(buildLetter(base, '').body, /\[Your name\]/);
  assert.doesNotMatch(buildLetter(base, 'Test Student').body, /\[Your name\]/);
});
