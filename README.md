# Comeback — Sit or defer?

**Live:** https://comeback-amber.vercel.app

For university students who were ill for 3+ weeks of a semester. In about 3 minutes they answer three short steps
(what happened, the exam, the university's rules) and get a clear verdict, **sit the exam or defer it**, with the
reasoning in hours, then a day-by-day catch-up plan or a ready-to-send deferral email.

More than one exam? "Add another exam" compares up to three. The exams share the same study hours, so the page shows
which ones fit, advises which to sit now and which to defer, and the student makes the final choice.

HW2 built the "Sit or defer?" decision helper as a prototype (`hw2-submitted/`, kept unchanged).
HW3 turns it into a live service with two technical features: **Analytics** and an **A/B split**.

## Feature 1: Analytics (PostHog)

**Why the product needs it:** we must see at which step students drop off and how many reach a decision:
"% who reach a decision in the first session" is our main input metric.

**Trade-off:** PostHog off the shelf (free tier; funnels and breakdowns are built in). We built only the event design
and the privacy setup, because a hand-made analytics backend would take days and add nothing for the student.

| Event | When | Properties |
|---|---|---|
| `app_opened` | page loads | `ab_variant` |
| `step1_completed` | "What happened?" done | `ab_variant` |
| `step2_completed` | "Your exam" done | `ab_variant` |
| `recommendation_viewed` | verdict shown | `verdict`, `rules_preset_used`, `ab_variant` |
| `next_step_opened` | catch-up plan or deferral email opened | `type` (plan / letter), `verdict` (`several_exams` from the comparison), `ab_variant` |
| `letter_copied` | "Copy email" pressed | `copied` (true / false), `ab_variant` |
| `numbers_expanded` | "See the numbers" opened (variant `plain` only) | `verdict`, `ab_variant` |

Dashboard "Comeback HW3" in PostHog (EU), four insights:
1. Main funnel: `app_opened → step1_completed → step2_completed → recommendation_viewed → next_step_opened`
2. A/B test: `recommendation_viewed → next_step_opened`, broken down by `ab_variant`
3. Verdicts shown (sit / borderline / defer / sit_and_claim)
4. Did students know their rules? (`rules_preset_used`: evidence for the "rules as data" next step)

All four exclude visits with `?variant=` in the URL: those are demo and test visits with a forced variant, so they
must not count in the experiment.

**Privacy by design** (students share health details, so we keep them out of analytics):
- No cookies and no local storage (`persistence: 'memory'`), so no consent banner is needed.
- No autocapture and no session recording: only the named events above. Answers, names, course names and
  health details never leave the page.
- Events go through our own domain (`/c7e/*`, a Vercel rewrite to PostHog EU), so fewer are lost to ad blockers,
  and data stays in PostHog's EU region.
- If PostHog is blocked or down, every call is wrapped in `try/catch` and the app works the same.

## Feature 2: A/B split (feature flag)

**Why the product needs it:** HW2 bet that students act on the verdict because they see the maths behind it
("~24 h needed, ~13.5 h available"). Before we build more on that bet, we need to check it with real users.

| Variant | What the student sees on the result screen |
|---|---|
| `numbers` (control, the HW2 version) | verdict, hours needed vs available, the reasons |
| `plain` | verdict only; the numbers and reasons sit behind "See the numbers behind this" |

**Hypothesis:** We believe that showing hours needed vs hours available up front will make more students act on
the verdict, as measured by the share of `recommendation_viewed` sessions that reach `next_step_opened`, per variant.

**Guardrail:** students told to defer must not open the study plan more often in `numbers` than in `plain`
(`next_step_opened` with `verdict = defer`, `type = plan`). Comeback never pushes ill students to sit.

**Trade-off:** the split is built by us: a 50/50 coin flip in the page, set in `CONFIG.AB_TEST`, about 10 lines.
It is free, needs no cookies and works even when PostHog is blocked. PostHog (off the shelf) counts the metric
per variant: the funnel broken down by `ab_variant`. The price: no built-in significance calculator, and a student who
reloads the page can land in the other variant. To see a jump from 50% to 65% with confidence we would need about
170 sessions per variant, so a class test shows the direction only.

For the demo, a variant can be forced: `?variant=numbers` or `?variant=plain`.

## Architecture

```
Browser (one static page: HTML + CSS + vanilla JS)
  ├─ CONFIG + pure logic: decide(), buildPlan(), buildLetter()   ← all answers stay here
  ├─ A/B split: pickVariant()  →  numbers | plain
  └─ track(event)  →  /c7e/*  (Vercel rewrite)  →  PostHog EU  →  funnel dashboard
Vercel: static hosting from app/, rewrites and security headers in vercel.json
```

No backend and no database: the decision is computed in the browser, so nothing personal is stored anywhere.

| Part | Buy or build | If it fails |
|---|---|---|
| The page: decision rules, plan, email, A/B flag | Build: it is what makes Comeback different | No server of ours to go down; an open page keeps working offline |
| Vercel: hosting and proxy | Buy (free plan) | The site is down; it is one HTML file, so any host can serve it |
| PostHog EU: events, funnel, A/B dashboard | Buy (free plan) | Events are lost; the student notices nothing |

Cost (list prices, 17 Dec 2026): 1,000 visits a month is $0. One million visits send about 5 million events: about $150
at PostHog, plus Vercel Pro from $20 a month.

## Run locally

Open `app/index.html` in a browser. Analytics stays off until `CONFIG.ANALYTICS.KEY` holds a PostHog project key
(it is a public key by design, safe in the page).

## Files

- `app/index.html` — the live app (deployed by Vercel)
- `vercel.json` — output folder, PostHog proxy rewrites, security headers
- `tests/` — tests for the decision logic, run with `node --test`
- `hw2-submitted/` — the HW2 prototype and wireframes, frozen

Not medical or academic advice: students should always check their university's policy.
