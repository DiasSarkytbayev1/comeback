// Run from the project folder: node --test
// Tests the pure logic inside app/index.html (no browser, no dependencies).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../app/index.html', import.meta.url), 'utf8');
const code = html.slice(html.indexOf('const CONFIG = {'), html.indexOf('/* ---------- 5. UI'));
const { decide, compareExams, compareVerdict, compareReasons, optionNotices, examLoad, buildPlan, buildPlanText, buildLetter } =
  new Function(code + '\nreturn { decide, compareExams, compareVerdict, compareReasons, optionNotices, examLoad, buildPlan, buildPlanText, buildLetter };')();

const base = { weeks: 3, condition: 'recovering', note: 'yes', course: 'Statistics 101', daysToExam: 10, totalTopics: 12,
  missedTopics: 6, hoursPerDay: 3, topicNames: [], deferDays: 5, nextWeeks: 12, noteRequired: 'yes' };
const run = (change) => decide({ ...base, ...change });
const planFor = (inp) => buildPlan([inp], decide(inp).dailyReal);
const all = (r) => [...r.reasons, ...r.warnings].join(' ');

test('demo case 1: Defer, 24 h needed, 13.5 h available', () => {
  const r = run({});
  assert.equal(r.verdict, 'defer'); assert.equal(r.hoursNeeded, 24); assert.equal(r.hoursAvailable, 13.5);
});
test('demo case 2: Sit, 36 h available, day 1 is topic 1 for 4 h', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 4 }; const r = decide(inp);
  assert.equal(r.verdict, 'sit'); assert.equal(r.hoursAvailable, 36);
  assert.deepEqual(planFor(inp).days[0].items, [{ exam: 0, topic: 'Topic 1', index: 0, first: true, hours: 4,
    step: 'Read the slides and notes, then solve practice questions.' }]);
});
test('the plan uses the topic names and says what to do in each block', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 3, missedTopics: 2, topicNames: ['Regression'] };
  const days = planFor(inp).days;
  assert.deepEqual(days[0].items, [{ exam: 0, topic: 'Regression', index: 0, first: true, hours: 3, step: 'Read the slides and notes, then start practice questions.' }]);
  assert.deepEqual(days[1].items, [
    { exam: 0, topic: 'Regression', index: 0, first: false, hours: 1, step: 'Solve practice questions.' },
    { exam: 0, topic: 'Topic 2', index: 1, first: true, hours: 2, step: 'Read the slides and notes.' }]);
});
test('one day left: no review day is promised', () => {
  const inp = { ...base, daysToExam: 1 }; const r = decide(inp);
  assert.doesNotMatch(all(r), /kept for review/);
  assert.equal(planFor(inp).days.length, 1);
});
test('the plan says honestly how many topics fit', () => {
  const plan = planFor(base);
  assert.equal(plan.fits, false); assert.equal(plan.covered, 3); // 13.5 h / 4 h per topic
});
test('copied plan has names, ticks and the start date', () => {
  const inp = { ...base, condition: 'recovered', hoursPerDay: 4, missedTopics: 1, daysToExam: 3, topicNames: ['Regression'] };
  assert.equal(buildPlanText([inp], 4, new Set([1]), 'Thu, 17 Dec 2026'), [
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

// ---- several exams ----
const stats = { ...base, condition: 'recovered', hoursPerDay: 4, nextWeeks: 20 };
const micro = { ...stats, course: 'Microeconomics', nextWeeks: 6 };
const history = { ...stats, course: 'History', missedTopics: 3, nextWeeks: 12 };
const names = (o) => o.sit.map((e) => e.course).join('+') + ' | ' + o.defer.map((e) => e.course).join('+');

test('one exam: the shared-hours rule gives the same ratio as decide()', () => {
  for (const condition of ['recovered', 'recovering', 'ill']) for (const daysToExam of [1, 2, 9, 40]) for (const missedTopics of [0, 1, 7]) {
    const inp = { ...base, condition, daysToExam, missedTopics }; const r = decide(inp);
    assert.equal(examLoad([inp], r.dailyReal).ratio, r.ratio);
  }
});
test('two exams on the same day: sit one, defer the one with the shorter wait', () => {
  const cmp = compareExams([stats, micro]);
  assert.equal(names(cmp.best), 'Statistics 101 | Microeconomics'); assert.equal(cmp.best.load.ratio, 1.5);
  assert.equal(cmp.everything.load.ratio, 0.75); assert.equal(cmp.everything.level, 'no');
  assert.deepEqual(cmp.options.map(names), ['Statistics 101 | Microeconomics', 'Microeconomics | Statistics 101', 'Statistics 101+Microeconomics | ']);
  assert.equal(names(compareExams([micro, stats]).best), 'Statistics 101 | Microeconomics'); // order does not matter
  assert.match(compareReasons(cmp).join(' '), /6 weeks, not 20/);
});
test('enough time for both: sit both', () => {
  const cmp = compareExams([stats, { ...micro, daysToExam: 30 }]);
  assert.equal(cmp.best.defer.length, 0); assert.equal(compareVerdict(cmp).title, 'Sit both exams');
});
test('three exams: at most 4 options are shown, the rest stay available', () => {
  const cmp = compareExams([stats, { ...micro, daysToExam: 14, missedTopics: 5 }, { ...history, daysToExam: 17 }]);
  assert.equal(names(cmp.best), 'Statistics 101+History | Microeconomics');
  assert.ok(cmp.options.length <= 4); assert.equal(cmp.options.length + cmp.more.length, 8);
  assert.ok(cmp.options.includes(cmp.everything));
});
test('below 100% we never say that sitting all is possible', () => {
  const list = [stats, { ...micro, daysToExam: 14, missedTopics: 5 }, { ...history, daysToExam: 17 }];
  assert.ok(compareExams(list).everything.load.ratio < 1);
  assert.match(compareVerdict(compareExams(list)).line, /isn’t enough time for all 3/);
  assert.equal(compareExams(list).enoughForAll, false);
  assert.equal(compareExams([stats, { ...micro, daysToExam: 30 }]).enoughForAll, true);
});
test('an exam past its deferral deadline is in every option', () => {
  const cmp = compareExams([stats, { ...micro, deferDays: 0 }]);
  for (const o of [...cmp.options, ...cmp.more]) assert.ok(o.sit.some((e) => e.course === 'Microeconomics'));
  assert.equal(names(cmp.best), 'Microeconomics | Statistics 101');
  const weak = compareExams([{ ...stats, hoursPerDay: 1 }, { ...micro, hoursPerDay: 1, deferDays: 0 }]);
  assert.equal(names(weak.best), 'Microeconomics | Statistics 101');
  assert.match(optionNotices(weak.best).join(' '), /extenuating circumstances claim/);
});
test('still ill: an exam within 7 days is never offered to sit, and we never push to sit', () => {
  const ill = (e) => ({ ...e, condition: 'ill' });
  const cmp = compareExams([ill({ ...stats, daysToExam: 5 }), ill({ ...micro, daysToExam: 20, missedTopics: 4 })]);
  for (const o of [...cmp.options, ...cmp.more]) assert.ok(o.sit.every((e) => e.course !== 'Statistics 101'));
  assert.equal(cmp.best.level, 'none'); assert.match(compareVerdict(cmp).line, /health comes first/);
});
test('no safe option: the student chooses, we do not', () => {
  const cmp = compareExams([{ ...stats, missedTopics: 9 }, { ...micro, missedTopics: 9 }]);
  assert.equal(cmp.best, null); assert.equal(compareVerdict(cmp).tag, 'Verdict: Borderline');
});
test('joint plan: earliest exam first, review and exam days kept free', () => {
  const late = { ...micro, daysToExam: 20 };
  const plan = buildPlan([late, stats], 4);
  assert.equal(plan.fits, true); assert.equal(plan.days.length, 20);
  assert.equal(plan.days[0].items[0].exam, 1);
  assert.deepEqual([10, 11, 20].map((d) => plan.days[d - 1].kind), ['review', 'exam', 'review']);
  const before = plan.days.slice(0, 9).flatMap((d) => d.items).filter((i) => i.exam === 1).reduce((h, i) => h + i.hours, 0);
  assert.equal(before, 24);
  assert.match(buildPlanText([late, stats], 4, new Set(), 'x'), /Day 11: Statistics 101 exam\./);
});
test('the plan fits exactly when the comparison says there is enough time', () => {
  for (let i = 0; i < 400; i++) {
    const rnd = (a, b) => a + ((i * 7919 + a * 31 + b * 17 + (rnd.n = (rnd.n || 0) + 1) * 104729) % (b - a + 1));
    const list = [0, 1, 2].slice(0, 2 + (i % 2)).map((k) => ({ ...stats, course: 'C' + k, daysToExam: rnd(1, 30), missedTopics: rnd(0, 9) }));
    assert.equal(buildPlan(list, 4).fits, examLoad(list, 4).ratio >= 1, JSON.stringify(list.map((e) => [e.daysToExam, e.missedTopics])));
  }
});
test('the letter mentions the other exams only when there are some', () => {
  assert.doesNotMatch(buildLetter(stats, 'A').body, /another exam/);
  assert.match(buildLetter(stats, 'A', 1).body, /another exam in the same period/);
});
