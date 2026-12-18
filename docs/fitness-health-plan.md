# Nick's fitness and health plan (as of Sat 2026-10-17; v2.23 research integration 2026-12-01, section 18)

**LOCKED 2026-12-01 at program v2.23 (owner decision); v2.24 walk-jog move unlocked by the owner the same day.** No changes to this plan or the program data without Nick's explicit unlock in that session. See `CLAUDE.md` "Plan lock".

Purpose: single source of truth for Claude Code working on this repo. Facts are tagged [stated] (Nick said it), [doc] (from his AI-Lab notes), [built] (exists in the app/database now), or [assumed] (a call made on 2026-10-09, change freely).

## 1. Situation

- ACL reconstruction (patellar tendon graft, BTB) with chondroplasty after a July 2026 injury. 2026-10-09 is post-op day 53 (about week 7.5). [doc]
- Knee: flexion past 110 degrees, about 10 degrees short of the good knee; full extension. Cleared for goblet squats and band work. PT limit: no squatting past 90 degrees. [stated]
- The graft is in its weakest biological window (ligamentization, roughly weeks 3-12). The plan loads progressively and early but avoids high-load terminal extension and anything impact until criteria are met. [doc]
- PT progress note, Fri 2026-10-16 (surgery 2026-08-17, post-op week 8.5) [doc]: flexion 126 active / 130 passive, extension 0, quad strength 4/5 (right leg 5/5). In clinic: double-leg press 100 lb x20, single-leg 80 lb x20, 8 inch step-ups and eccentric step-downs, recumbent bike full revolutions. Still unable: running, jumping, uneven ground, step-over-step stair descent. Plan of care 2-3 visits a week for 12-14 weeks from 10/16; long-term goals in 16-18 weeks: 125 degree flexion, 5/5 strength, normal gait and stairs, walk 1 mile, return to golf.
- Bike: resistance and duration as tolerated (PT, stated 2026-10-17). Stay seated: no standing climbs until strength is 5/5 or PT clears it [assumed; ask PT].
- Next surgeon visit: week of 2026-10-26. [doc]
- Goals: preserve muscle, fat loss once cleared, improve VO2max, long-term longevity framework from Attia's Outlive. Soft recomp, not a cut, until full training returns. [stated]
- Work: Director of Marketplaces. Office Mon/Tue/Thu, WFH Wed/Fri. Leaves for the office by about 8:30 AM. PT is Wed and Fri 7:40 AM. [stated]
- Equipment (all he has): barbell, plates, adjustable dumbbells, bands, squat/power rack, Peloton bike, treadmill, adjustable bench with a leg developer (Gold's Gym Platinum, replaced the Bowflex bench 2026-11-09: seated leg extension and prone leg curl, plate-loaded, 2.5 lb steps). No leg press, cable or pulldown machine, elliptical. [stated] No cable exercises in the program; dumbbell or barbell first, bands only where needed (he has a few), mainly the PT HEP drills (2026-11-16, program v2.20). [stated]

- Cardio plan from 2026-11-16 [stated]: Tue VO2 intervals (10 min warm-up, 4 x work with equal easy recovery, 5 min cool-down, seated, cadence-driven, HR 165+ by the end of each interval); Thu Zone 2 45 min; Sat 7:00 AM long Zone 2; Sunday off (walk only). Week of 11/16: Tue Zone 2 45, Thu 4 x 3, Sat 60. Progression by week: 4 x 3 / 60, 4 x 3 / 65, 4 x 4 / 70, 75, 80, 90, then hold. Zone 2 = HR 130-145, hard cap 145 (Settings › Cardio). Sprint finisher (Thu, from week 5, 4-6 x 20-30 s all-out) only once sprint_finisher_cleared is set. Fallbacks: missed Saturday -> Sunday morning; 2 rides -> keep Tue and Sat; knee flare-up -> Tue intervals become Zone 2 for the same minutes. Owner cleared for hard efforts 2026-11-17.

- PT progress note, Thu 2026-11-19 (OrthoIllinois, chart visit 32) [doc]: L flexion AROM 130, extension 0, MMT 5/5 flexion and extension both sides, LEFS 23% impaired (about 62/80, inferred), pain 0 rest / 1 activity. Fast stair descent still hard. Long-term goals 1-5 met; golf progressing. Plan of care 2-3x/week for 4-6 weeks from 11/19. Ortho (Dr. Kazaglis) 11/10, verbal [stated]: light jogging and light jumping/landing OK; no full or partial golf swing before 2026-12-22.

## 2. Boundaries between systems

- FitnessApp (this repo, Supabase "Fitness App"): lifts, cardio, recovery, habits, knee tests (the `/program/review` weekly test summary), body metrics. The scored weekly review (`/weekly-review`, Monday auto-draft) was retired 2026-11-22 [stated: owner does the testing, not the reviews]; nutrition is not tracked. Upper-body training and cardio live here.
- PT Tracker (repo Pilchern/PT-Tracker, Vercel nick-pt-tracker): absorbed into FitnessApp 2026-11-03 and frozen; it redirects to `/program/knee`. Knee tests, gates, clinic visits, PT HEP and walking data live here. Older lines below that say "do not merge" or point at the PT Tracker are history.
- Changed 2026-10-19 [stated]: loaded leg training now lives in FitnessApp as a data-driven post-op program (blocks by post-op week, legs first on Mon/Wed/Fri then the upper template, 3-tap knee check, gates, progression). The PT Tracker keeps strength tests, gait data and return-to-sport gates; the Sunday test day links out to it. Still do not merge the apps. Open: whether the PT Tracker's Mon/Tue/Thu loaded knee blocks should stop now that legs run here (avoid doubling volume).
- AI-Lab (local files, ~/AI-Lab): life OS notes. Edits to its context/ files need Nick's approval. No JumpFly client data in personal repos.

## 3. Weekly schedule (program v2.1, weeks 9-12)

Lifts Mon/Wed/Fri (legs and upper in one session, supersets). Accessory block plus Peloton Tue/Thu, long ride Sat, test day plus walk Sun. Source: `supabase/generators/program_v2.py` (v2.1). Minutes are the app's own estimate (warm-up 5, gait drill 3, transitions 4, 40 s per set, 15 s per plyo set, rest 150 s main / 90 s per pair / 60 s other) [built].

| Day | Work | Training | Est. min (wk 9 / wks 10-12) |
|---|---|---|---|
| Mon | Office | Legs + Push | 43 / 49 |
| Tue | Office | Accessory circuit, then Peloton Zone 2 30-45 min | 10-12 + ride |
| Wed | WFH, PT 7:40 | Single-leg + Pull | 46 / 47 |
| Thu | Office | Accessory circuit, then Peloton (Zone 2 in wk 9; from wk 10 seated tempo intervals at cadence 85-95, 45 min, once the `intervals` gate is cleared, seated Zone 2 45 min until then) | 10-12 + ride |
| Fri | WFH, PT 7:40 | Quad + Arms (landing prep from wk 10 once the `plyo_double` gate is cleared, normal knee check only) | 46 / 56 |
| Sat | Off | Peloton Zone 2 (long) 45-60 min | ride |
| Sun | Off | Test day + walk | - |

Target length [stated 2026-10-19]: about an hour a lift day, a little under or over is fine. v2.1 (2026-10-19) tuned every block to 43-63 min with all gates open (was up to 75): standalone curls and triceps ride in the last superset, the two isometric angles pair, the Tue/Thu block is one 2-round circuit (its single-leg calf raise repeated Monday's), golf drills 2 sets, Wednesday rows and single-leg RDLs 3 sets. Volume was cut only where it sat above target: quad sets now 12-16 a week in every block (Block 2 was 21, Strength A2 18), back 11 sets a week (was 13). Kept: every main lift, its rest, and all knee-specific work. Added: single-leg calf raise on Mondays from Block 2 (calf capacity for running). Block 3 and Strength A2 Mondays estimate 62-63 min because bench keeps its 5 heavy sets.

Daily non-negotiables: PT home sheet AM and PM (PT Tracker), 8,000 steps, protein about 180 g, fixed wake time, bed about 10:00 PM, alcohol under 7 drinks per week.

## 4. Strength (program v2, legs and upper together)

Current [stated 2026-10-19]: program v2.1 (`supabase/generators/program_v2.py`; v2.1 seed `20261020150000` live since 2026-10-19) replaces v1 and the pre-v1 Push/Pull/Arms lists. The /program page and the /strength program card follow it; the Mon/Wed/Fri templates were rebuilt from v2 Block 1 and are only the fallback when the program card is not showing. "Knee block first" below means the leg work.

Rules: knee block (PT Tracker) first while fresh, then upper. Seated or supported DB work only; no standing heavy presses or unsupported bent-over rows yet. Pull-ups/chin-ups: reach the bar from the bench, step down onto the bench with the RIGHT leg, then the floor; no jumping or dropping. If that feels unsafe, use band pulldowns. Bench: feet flat, do not tuck the left foot under the bench. Get on/off benches and the floor leading with the right leg; do not kneel on the left. Load rule: last 2-3 reps hard, form clean, knee pain 3/10 or less; hit the top of the rep range on all sets, then add weight next session. Add load before reps, never both in one week.

Program v2 lift days, Block 1 Build (weeks 10-12; week 9 On-ramp is the same list at 2-3 sets of 12, RIR 3-4, no landing prep). Letters are supersets: alternate A1 and A2, rest after the pair. The /strength program card is the live version with gates, deloads and loads [built].

Mon Legs + Push:
- A1 Barbell Pin Squat (to 90°) 4 x 10-12 (Goblet Box Squat until the barbell gate) / A2 Lateral Raise 3 x 15-20
- Cuff Knee Extension (90→45°) 3 x 12-15 per leg
- C1 Barbell Hip Thrust 3 x 10-12 / C2 Barbell Bench Press 3 x 8-10
- D1 Incline Dumbbell Press 3 x 10-12 / D2 Single-Leg Calf Raise 3 x 12-15 per leg

Wed Single-leg + Pull:
- A1 DB Step-Up (12") 3 x 10-12 per leg / A2 Pull-Up 4 x 2-4 (A3 Lateral Raise only with shoulder emphasis on)
- B1 Split Squat (to 90°) 3 x 10-12 per leg (Rear-Foot-Elevated from week 11) / B2 Dumbbell Row 4 x 10-12
- C1 Slider Hamstring Curl 3 x 10-12 / C2 Face Pull 3 x 15-20 / C3 Dumbbell Curl 2 x 12-15

Fri Quad + Arms:
- Landing prep from week 10, behind the `plyo_double` gate (v2.2, 2026-10-20: PT 10/16 "still unable: jumping") and a normal knee check: Squat to Calf Raise 2 x 10, Snap-Down to Stick 3 x 5, Double-Leg Pogo (low) 2 x 10
- A1 Spanish Squat 3 x 45 s / A2 Chin-Up 3 x 3-5
- Banded Knee Extension (90→45°) 3 x 20-25 per leg, +1 left set (replaced the isometric 2026-11-07; quad strength is measured by the Sunday crane test, fresh)
- C1 Heel-Elevated Goblet Squat (to 90°) 3 x 12 / C2 Close-Grip Bench Press 3 x 8-10
- D1 DB Single-Leg RDL 3 x 10 per leg / D2 Dumbbell Shoulder Press 3 x 10-12 / D3 Tricep Extension 2 x 12-15

Tue/Thu accessory circuit (before the ride), 2 rounds: Copenhagen Side Plank 20 s per side, Perturbation Balance 30 s per leg, Dead Bug 10 per side, Suitcase Carry 30 m per side (from week 14), Pallof Press 10 per side (weeks 10-18), Bent-Knee Calf Raise 15-20, Banded Lateral Walk, Banded Knee Extension. (v2.13, 2026-10-26: core restored after a muscle-group audit.)

Dropped from the pre-v1 upper lists: Cuban Press, Weighted Floor Crunch, DB Seated Side Bend, Dead Hang, Hammer Curl, Band Anti-Rotation Press.

Not yet allowed (ask PT 10/14): farmer carries (standing loaded), barbell back squat, loaded step-ups to higher boxes, heavy standing presses.

Short on time: cut upper accessories first. Never cut the knee block, never cut the daily ROM anchor.

Pre-injury baselines (resume targets after clearance, re-enter light over 2-3 weeks): bench 195x5-7, squat 195x4-5, OHP 110x8, RDL 155x6, pull-ups 8-10 strict. [doc]

## 5. Cardio

- v2.23 (2026-12-01) [stated]: Tue VO2 4x4 (unchanged), **Thu tempo 35-40 min** (8 min easy, 25-30 min at 140-155 bpm, talking hard; Settings › Cardio tempo band) replacing Zone 2 45 + 6 x 20 s sprints (sprints dropped: two hard efforts the night before Friday plyos and lift), Sat long Zone 2 (unchanged). Weekly about 138 min rising to 168 as Saturday ramps [computed], over the ~120 min target [fact, Galpin]. See section 18.
- v2.24 (2026-12-01) [stated]: walk-jog on Sunday only (plus PT days, owner expects about twice a week). A walk-jog day turns that day's interval ride into a short Zone 2 ride, so the Tuesday walk-jog was costing the week's only VO2 session and the monthly bike test. Tuesday VO2 now runs as planned.

- Zone 2 target (since 2026-11-17): 130-145 bpm, hard cap 145, set in Settings › Cardio (`zone2_hr_low/high`), conversational pace. Earlier: 125-144 (65-75% of max HR 192). The power band 97-130 W (56-75% of FTP 173 W, tested 2026-05-21) is pre-injury and too high until a retest after surgeon clearance. [doc/stated]
- Heart rate check (2026-11-22) [fact/inferred]: heart rate comes from the Apple Watch. Max HR 192 is from 2023 (189-192 on six rides that year); the 2026-05-21 FTP test reached 187, so the true max now is about 188-190 [inferred]. Resting HR median 67 (Sep), 69.5 (Oct), 71 (Nov), up with detraining. 130-145 is 68-76% of max and 49-61% of heart rate reserve, sitting on the 180-age rule (148, minus 5 on return from injury = 143). Karvonen 60-70% would put Zone 2 at 144-156, inflated by the higher resting HR; keep 130-145 [inferred]. Recalibrate from VT1 at the 2027-02 lab test. Watch zones set by hand to match: Z1 under 130, Z2 130-145, Z3 146-157, Z4 158-169, Z5 170+ (iPhone Watch app › Workout › Heart Rate Zones › Manual). The VO2 target 165 sits in Z4; 4 x 4 work at 90-95% of max is 173-182, which 3 min intervals rarely reach on wrist HR.
- Zone 2 by power (2026-11-22) [app/inferred]: Zone 2 minutes are now credited by a provisional 65-90 W band (`PROVISIONAL_ZONE2_WATTS`, `ZONE2_CREDIT_BY = "power"` in `strain-sleep.ts`); a minute in the band whose heart rate is above the Settings high end (145) does not count; rides with no power fall back to the 130-145 bpm band. Why: wrist HR at the same effort swung 20+ bpm (143 at 55 W on a weekday evening, 119 at 70 W on a Saturday morning). Band from the rides that held 130-145 bpm (65-72 W averages including warm-up, 89 W on a fresh day). After the FTP retest set `PROVISIONAL_ZONE2_WATTS` to null and update `CURRENT_FTP_WATTS`. Past rides keep their stored minutes (no per-sample data is kept).
- Power gap (2026-11-22) [fact]: Health Auto Export has carried the power series on automatic syncs since 2026-11-20 (11/17 and 11/19 re-synced with watts). Rides last synced before then have no watts until re-exported: 10/15, 10/20, 10/27, 10/29, 11/03, 11/06, 11/11. The 11/22 ride arrived three times with heart rate but no power, so Apple Health has no Peloton power for it [inferred]: check that ride's source in the Health app (Peloton vs Apple Watch).
- How rides are measured (2026-10-17) [doc]:
  - Bike is the original Peloton Bike (model PLTN-RB1VQ-2). Its watts are estimated from resistance, consistent ride to ride but possibly 10-30% off true power (forum and review reports). Zones as % of an FTP tested on this bike and trends are valid; absolute W/kg and formula VO2max estimates are not.
  - Zone 2 minutes are credited by heart rate, 125-144 bpm: 65-75% of max HR 192, the highest HR across the Strava history, reached on several activities (`MEASURED_MAX_HEART_RATE`). Set Peloton's max HR to 192 so its zones match. Heart rate is used until FTP is retested after surgeon clearance, because the 173 W FTP is pre-injury and its 97-130 W band sits above current Zone 2. Watts are still recorded on every ride. After the retest, update `CURRENT_FTP_WATTS` and set `ZONE2_CREDIT_BY` to "power". Do not lower FTP by guesswork.
  - Peloton's heart rate comes from the Apple Watch, so Peloton and the app read one source.
  - Rides as of 2026-10-17 are easy: 41-51 W. Heart rate at those watts swings widely: average 109 on a Saturday morning, 127 and 143 on weekday evening rides after the knee block (watts missing for the 143 ride). Either fatigue from the knee block and the workday, or optical error. A chest strap settles which, so it is worth buying; until then read heart-rate Zone 2 minutes on weekday rides with caution.
  - Aerobic fitness trend: median heart rate at Zone 2 watts after a 10 min warm-up, 4-week windows. Valid once HR is trustworthy: buy a chest strap (Polar H10), pair it to the Peloton, and do not start a Watch workout. The app prefers Peloton-relayed HR over the Watch automatically.
  - VO2 trend: best 5 min watts on max-effort rides (once VO2 work is cleared); confirm against the lab VO2max test around 2027-02.
  - Retest FTP every 6-8 weeks and after any calibration, service or pedal change, then update `CURRENT_FTP_WATTS` in the app. Do not use Health Auto Export per-second workout data (payload too large for the webhook).
- Progression, resistance and duration as tolerated (PT 10/16) [stated/assumed]:
  - Full revolution, seat high, seated. Raise cadence first (85-95 rpm), then resistance in 2-3 point steps, to hold 125-144 bpm in the main block. 10 min easy warm-up, 5 min cool-down; steady rides (Low Impact, Scenic, Just Ride), no Power Zone classes until FTP is retested.
  - One change per ride (resistance or length, not both). Next morning: swelling and pain unchanged, keep or progress; swelling up or pain above 2/10, roll back to the last good level for 2-3 rides.
  - Ride length about +10% a week at most: 40 + 40 + 60 = 140 min now (templates), then 45 + 45 + 60, toward 150+ min of Zone 2 (Attia about 3 hr/wk; Huberman 150-200).
  - Hold, do not progress, when resting HR is up 3+ bpm, readiness is red, or Zone 2 heart rate creeps up at the same watts across a week. [app, 2026-11-22: the today card's ride goals hold +5 W on resting HR 3+ over its 28-day median, Zone 2 HR up 3+ at the same or lower watts within 7 days, or a knee check that is not normal. The readiness score itself is not checked there.]
- VO2 work (4x4 at 184-208 W, recovery about 87 W) stays parked until the surgeon visit AND pain is 2/10 or less AND no swelling after Z2. Pre-injury this was a Saturday session. In the app (v2.2, 2026-10-20) every interval ride (climb, 4 x 4, VO2) waits on the `intervals` gate ("Bike intervals (climb, threshold, VO2)", earliest 2026-10-26) and runs as seated Zone 2 for the same minutes until it is cleared in Settings.
- Target structure [stated 2026-10-12]: three rides Tue/Thu/Sat, two Zone 2 and one VO2 4x4. Until the VO2 gate above is met, all three stay Zone 2 (the current templates). At the switch the VO2 ride goes on Tuesday [assumed: first ride of the week, the 4x4 is the shortest session on an office day, and Saturday stays the long Zone 2]. Two Z2 rides carry the weekly Z2 total, so the 150 min target means about 60 + 90 min, or accept less Z2 for the VO2 work.
- No running, jumping or plyometrics. The patellar tendon is the weak link in a BTB graft; plyo needs a clinician sign-off.
- Return-to-run criteria (all required): full extension; flexion within 5% of the other knee; trace effusion at most; pain 2/10 or less; quad strength at least 80% LSI. Villena 2025 markers: single-leg press 1.25x bodyweight, 30 step-and-holds, Y-balance 90% or better. Ask PT to measure quad dynamometry on both legs.

## 6. Daily habits (FitnessApp, supplements.kind = habit)

1. Foundation Training 8-10 min (Eric Goodman: founder hold, decompression breathing). Evidence is promotional only; treated as a posture/warm-up habit, not part of the strength budget. Guided routine in the app (`/routines/foundation`, about 8 min, all standing: decompression breathing and two rounds of founder holds, arms back/forward/overhead).
2. Morning sunlight 10-20 min after waking.
3. 7,000 steps (auto-ticked from synced Apple Health steps; the bridge is live via Health Auto Export since 2026-10-12). Ladder to 8,000 by 10/26 [stated 2026-10-12]; edit the habit name to move the threshold.
4. Mobility 15 min (static stretching; no knee-loaded stretches while rehabbing). Guided routine in the app (`/routines/mobility`, about 14 min: neck, doorway chest, lat, cross-body shoulder, seated thoracic rotation and extension, wrists, strap hamstrings and wall calves both sides, then left-hip-flexor and right figure-4 only). Content lives in `apps/web/src/lib/routines.ts`; each habit's Guide link and the end-of-routine "Mark done" tick the habit.
5. Protein 180 g (added 2026-11-22): tick when the day's protein target was hit; the only nutrition signal besides the weekly weight trend.

Already tracked elsewhere in the app, do not duplicate: cold plunge (recovery check-in and the Today card; from 2026-12-01 Tue/Thu/Sat/Sun mornings only, never a lift day, 55F, 5 min, then sunlight), wake and bed time (recovery check-in), alcohol (recovery check-in), supplements (kind = supplement).

## 7. Recovery and sleep

- Anchor the wake time, not the bedtime [stated 2026-10-12: bedtime and wake should not be set in stone; struggling to fall asleep and to get up before 6:30]. Ranked by value: (1) same wake time 7 days a week, 6:00 AM give or take 30 min, weekends included [stated 2026-10-19: moved from 6:30 to 5:30 because the household is up at 5:30 and sleep after that is fragmented; same day, owner set 6:00 instead]; (2) a fixed wind-down (phone-free from 8:30 PM, dim lights, caffeine cutoff 11 AM); (3) morning light right after waking; (4) a fixed bedtime, lowest, and counterproductive with trouble falling asleep. Basis: CBT-I (fixed rise time, sleepy-gated bedtime) and sleep-regularity research (Windred 2024, UK Biobank).
- Bedtime: in bed and trying to sleep 9:30 to 10 PM [stated 2026-10-19]. That is about 8 h in bed (Attia: 8-9 h), about 7.5 h asleep, which is the app's sleep target (readiness and sleep need). Awake more than about 20 min: get up, dim light, return when sleepy. Replaces the 2026-10-12 "not before 9:45, asleep by 10:30" window.
- Watch data, 6 nights to 2026-10-12 [fact]: about 8.2 h asleep, 8.6 h in the sleep window, 6.9 to 9.25 h range. Duration is fine; the 2.3 h swing points to irregular timing [inferred]. Track wake-time variability (bedtime and wake now sync from Apple Health), not a bedtime hit rate. Night knee pain delaying sleep onset is a PT question, not something to coach here.
- Cold plunge (changed 2026-12-01, v2.23): Tue/Thu/Sat/Sun mornings only, never on a lift day (Mon/Wed/Fri or a make-up lift). Post-exercise cold water immersion blunts hypertrophy but not max strength [fact: Roberts 2015, Fyfe 2019]; a morning plunge ~10 h before an evening lift is likely a smaller effect [inferred], but moving it costs nothing and left-quad growth is the top priority. Cold showers any day. The Today card hides the tap on lift days; the Recovery form warns.
- Wearable: keeping the Apple Watch, no ring [stated 2026-10-12; replaces the earlier Oura Ring 5 plan]. iPhone user; steps and sleep also feed UHC Rewards. Withings scale for weight. Health Auto Export relays Watch and Peloton data to the app hourly.
- Recovery coaching in the app already warns on soreness 8+ and low readiness.

## 8. Nutrition

- 2026-11-22: nutrition not tracked at all [stated]; the Cronometer relay stopped after 2026-11-08. Protein is a daily yes/no habit, "Protein 180 g" (section 6).
- 2026-11-09: food logging removed from the app (owner request). Protein is tracked mentally; the weekly weigh-in trend is the only fuel signal the app reads. [stated]
- Recovery mode, not a cut: small surplus above maintenance, protein holds at about 180 g/day, eat to satiety with protein priority. Actual TDEE is lower right now than pre-injury. Anchor-based meals, no calorie logging app. [stated/doc]
- Weekday anchors: morning shake (whey + collagen + milk), 10:30 AM Greek yogurt + berries + flax + granola, psyllium husk before lunch, 2 PM lean protein + controlled carbs, post-lift whey only if dinner is more than 30-45 min out, dinner protein-centered with 2 Brazil nuts. Total about 160-185 g protein. Protein powder: Huel Black vanilla. [doc/stated]
- Appetite note: not hungry until about noon during rehab; likely still short on protein and calories. Watch the weekly weigh-in trend (Withings) rather than logging.
- Fiber 35 g (2026-12-01): 13-15 g per 1,000 kcal x 2,450 = 32-37 g [fact, Galpin; computed]; profile target 38 -> 35. Not logged; awareness only.
- 2026-12-01 [stated]: no logging; eating protein before noon now (Greek yogurt + Huel shake). Targets 2,450 kcal / 200 g protein / 255 g net carbs / 70 g fat (Settings). No cut until the left-leg strength LSI is near 90% [fact rule, Galpin: rehab may need ~+10% kcal]. Creatine 5 g already in the stack.
- The post-clearance cut (day-specific calories, deficit math, stall diagnostic) is parked in AI-Lab fitness-resumption-reference.md. Do not reactivate before full training returns.
- Pace guard: losing over 1.5 lb/week means add calories; under 0.5 lb/week means audit weekends before cutting weekdays. [doc]
- Winter-to-summer body composition plan (lean gain, then cut) is in section 17, pending the 2026-10-24 DEXA.

## 9. Open conflicts and decisions

1. PT Tracker schedules loaded knee sessions Mon/Tue/Thu. Since the 2026-10-12 switch, Monday pairs the knee block with the Push lift and Tue/Thu pair it with the bike. The strength template notes still say "knee block first", which only applies on Monday now. PT Tracker was left unchanged.
2. The AI-Lab Phase III plan lists lifts Mon/Tue/Thu (Push/Pull/Arms with knee blocks). Nick's instruction overrides: lifts Mon/Wed/Fri as of 2026-10-12 (was Tue/Thu/Sat from 2026-10-09). The AI-Lab docs have not been updated; edits need his approval.
3. Resolved 2026-10-12: three rides, two Zone 2 plus one VO2 once cleared (section 5).
4. Resolved 2026-10-17: bike resistance and duration as tolerated (PT). Farmer carries still need PT confirmation.
5. Foundation Training and dead hangs were additions; Nick can drop either.

## 10. PT visit ask list (from 2026-10-14; carry open items forward)

- Quad dynamometry both legs; contralateral knee ROM measured.
- Seated band knee extension 90-45 degrees: OK to load heavier?
- Loaded step-up height and barbell limits (pin box squat to about 60).
- Medicine ball weight for the chest squat.
- Does the 10/9 sheet replace the 9/1 home program?
- Single-leg press and Y-balance criteria; jog and plyo criteria.
- Answered 10/16: bike resistance and duration as tolerated. Still to ask: standing carries; standing (out-of-saddle) climbs on the bike.
- Routines: OK to add the left-leg-forward split-stance stretch (right hip flexor), seated figure-4 on the left, the woodpecker, and floor work (8-point plank, prone extension)? Until then they are left out of the mobility and Foundation routines.
- Book the surgeon follow-up for the week of 10/26.

## 11. Health admin (time-sensitive)

- Call the PCP (McGowan) to unblock bloodwork: apoB and Lp(a) (Attia), plus the semen analysis for family planning (trying to conceive since Sept 2026). Do it before the out-of-pocket window resets on 12/31. [stated/doc]
- Workers' comp (Hanover) claim for the July knee injury is open.
- The surgeon visit week of 10/26 is the gate for everything marked "parked".

## 12. Post-clearance structure (conditional, after surgeon sign-off)

- Lifting 3x/week full body (Mon/Wed/Fri); the knee work folds into strength days instead of separate sessions. Re-enter light over 2-3 weeks; baselines in section 4. Missed lift: move to the next available day, do not double up.
- Cardio: Tue/Thu/Sat, two Zone 2 rides plus one VO2 4x4 (Tuesday); weekly Z2 150-180 min; retest FTP after returning to structured riding, then every 6-8 weeks.
- Run-walk only after the section 5 criteria. Golf only after ortho clearance.
- Nutrition: reactivate the cut from the parked reference.
- Long-term targets, not current: dead hang 2 min, farmer carry about half bodyweight per hand for 1 min, protein about 1 g/lb, heavy lifting about 4x/week per Attia, stability work.

## 13. Evidence notes (so you can push back)

- Attia/Outlive: Z2 about 3 hr/wk, VO2 4x4 once or twice a week, strength emphasis, protein about 1 g/lb. Critics note overstated VO2 causality and a vague "stability" pillar.
- Huberman: Z2 150-200 min/wk, one HIIT, resistance 2-4x/wk, morning light, no ice bath right after lifting.
- Foundation Training: no peer-reviewed trial found.
- BFR: weak evidence, high bias risk; not owned, not recommended unless PT sets dosing.
- Graft loading: early controlled loading likely helps (Forelli 2025); avoid high-load terminal extension and full-range high-force work for 6-9 months (Wilk 2021).

## 14. What exists in the app now [built]

- Dashboard (rebuilt 2026-10-12): Today card with a daily readiness score (v4, 2026-11-03: HRV trend and last night, overnight heart rate, vitals, sleep amount/debt/quality/timing, yesterday's strain and the week's load, yesterday's fuel and drinks, soreness/stress/energy/knee check, each against a 30-day baseline on a continuous curve; a one-tap how-you-feel at 30%; caps on vitals together, feeling rough, soreness 8+, knee off, 3+ drinks; an estimate, not a medical measure) and a one-line call for today's planned session; Plan card (templates over the week, Done/Missed/Planned, Z2 vs template target); habits (tap saves); "What changed" trend notes (wake time vs 6:30 target, cardio, resting HR, weight, lifts); Body.
- /strength: Today's plan callout; Load plan prefills sets; weight starts at the last logged working-set weight, with "Last (date): 165 x 8, 8, 7".
- Live database seeded by hand: 3 strength templates (Mon Heavy legs + Push, Wed Single-leg + Pull, Fri Quad isolation + Arms; legs added 2026-10-19), 3 cardio templates (Tue 30, Thu 30, Sat 45), 4 habits, protein target 180.
- Schema: supplements.kind (supplement | habit), migration applied live.
- Live data counts at last check (2026-10-12): 144 rides (131 historical Strava, the rest from Apple Health), 294 body metrics, 0 lifts logged, recovery rows created nightly by the Apple Health sleep sync, 0 nutrition logs.
- Apple Health (Health Auto Export, hourly): steps (auto-ticks the steps habit), resting HR, HRV, VO2 max, sleep with bedtime and wake, Peloton rides. Withings syncs daily.
- Docs: CLAUDE.md, CURRENT_STATE.md "Start Here", TECH_DEBT.md TD-039/TD-040, FitnessAppContext.md session log.

## 15. Suggested next work, ranked

1. [done 2026-10-12] Apple Health bridge (Health Auto Export) to the existing webhooks for steps, sleep and rides; then auto-check the 7,000 steps habit from daily_activity_metrics. Biggest tracking gain, no new schema.
2. After PT 10/14: edit the cardio templates' targetZone2Minutes and durations for the 40/40/60 ramp. No code change needed.
3. [done 2026-10-09] Weekly review: include plan adherence (sessions done of scheduled) and habit completion in the auto summary and the AI draft.
4. [done 2026-10-09] Dashboard: show the weigh-in trend next to protein-hit days, since the rehab goal is a small surplus.
5. [done 2026-10-20] Decide TD-040: the program is the single source for the weekly schedule and Zone 2 target (templates only for a week no program covers); profiles.baseline_schedule is retired and dropped after deploy.
6. At surgeon clearance: swap templates to full-body lifts, add the VO2 session template, add a run-walk cardio sessionKind only if the domain needs it.
7. Do not build: a calorie logger, a knee rehab module, or a generic habit engine. Split habits out of the supplements tables only if they need per-day schedules or targets (TD-039).

## 16. Working style Nick expects

Answer first, direct, short. Smallest clean change reusing existing patterns. Name tradeoffs and opportunity cost. Tag numbers as fact, inferred or hypothesis. Do the math in code. No new docs or files unless asked, other than keeping the repo docs current. Never touch credentials, .env files or GitHub keys. Ask before external sends, calendar items, purchases over $200, and edits to AI-Lab context files.

## 17. Body composition plan, pending the 2026-10-24 DEXA [stated/assumed 2026-10-14]

Update 2026-10-25 [fact]: baseline DEXA done (22.8% body fat, 42.1 lb fat, 135.2 lb lean, ALMI 8.04, FFMI 19.3, leg lean LSI 90.1, VAT 0.09 lb). BF is above 18%, so Path B (no bulk). Locked 12-week plan: about 2,450 kcal, 200 g protein, 255 g net carbs, 70 g fat, 38 g fiber; rescans about 2027-01-16 and mid-April 2027, then every 6 months. Targets live in Settings > Body composition and show on /body/dexa; the drafts below are superseded where they conflict.

Goal [stated]: visibly lean and muscular by late May/early June 2027, built for hiking, golf, sports and longevity, not maximum size. Lock the targets below once the DEXA is back; until then they are drafts.

Starting point (Withings BIA, mid-October; directional only, foot-to-foot BIA is skewed by the atrophied, swollen left leg) [fact]: about 177-178 lb, about 21% body fat, about 141 lb lean, FFMI about 19. Weight down about 14 lb from spring 2026; flat since mid-September. Roughly half the loss is inferred to be lower body (operated thigh and glute, 3-7 lb) plus water and glycogen (3-5 lb); fat about 5-7 lb. Drivers: post-op unloading, a no-appetite week, stopping cannabis (appetite drop is a known withdrawal effect). Nick is lower-body heavy, so leg loss is likely at the high end.

Decision rule after the DEXA:
- DEXA body fat 18% or less: a short lean bulk (+300-500 kcal) through January is viable.
- Above 18%: no bulk. Lean gain at +100-200 kcal (default, Path B below).

Draft plan (Path B):
- Phase 1, now to Jan 31 (rebuild): +100-200 kcal, protein 180 g, extra carbs around lifts. Weekly average weight +0.25-0.5 lb; faster with a growing waist means pull back. Upper-body hypertrophy Mon/Wed/Fri (8-12 reps, 1-2 in reserve); legs follow PT; ask PT about loaded hip thrusts/glute bridges. Z2 ramp to 150-180 min, VO2 4x4 once gated. Steps to 10,000 by January. FTP retest mid-January (aim 185 W or more). Expected peak about 185-187 lb.
- Phase 2, Feb 1 to May 31 (cut): -400-500 kcal, 0.75-1 lb/week, protein 180 g, reactivate the parked cut reference if full training is cleared. Full body 3-4x/week heavy (4-8 reps) plus carries, single-leg and rotational core. Two Z2 rides plus one VO2 4x4. If leg loading is still restricted at month 6, start the cut in March and accept about 15% in June.
- Phase 3, June to Sept: maintenance, golf, hiking, lift 3x/week. A real lean bulk next fall from about 14% if more size is wanted.
- Return to sport: golf in steps (chip/putt, half swing, full swing) on ortho clearance; ask about lead (left) knee rotation [assumed right-handed]. Cutting/pivoting sports not before month 9 (mid-May 2027) and passing return-to-sport tests (Grindem 2016: reinjury risk fell about 51% per month of delay up to 9 months). Hiking descents: step-down progression, poles at first.

Draft June 1, 2027 targets (reset in DEXA terms after the baseline):
| Area | Target |
|---|---|
| Weight | 168-174 lb (172-180 acceptable if lean mass lands higher) |
| Body fat (DEXA) | 13-15% |
| Lean mass | back to pre-injury about 148 lb or more |
| Leg symmetry | left leg lean within 5% of right; quad strength 90% or more of the other leg |
| Resting HR | under 60 |
| FTP | about 215 W (about 2.8 W/kg at 170 lb) |
| VO2max | lab baseline in Feb, +10% by June |
| Strength | bench 195x5, pull-ups 10+, dead hang 90 s, farmer carry 70 lb per hand for 1 min; squat/RDL back to pre-injury as PT allows |

Testing:
- DEXA at LiveLean, Saturday 9:40 AM, same machine every time: 2026-10-24 (baseline), about 2027-02-01 (end of Phase 1, add a cycle VO2max test once max efforts are cleared), about 2027-06-01. Confirm the repeat-scan price and the scanner model at the first visit. Lean changes under about 2 lb between scans are noise.
- Skipped: RMR (no calorie logging to plug it into; the weight trend answers it), DexaFit movement screen, sweat/sodium, nutrition consult.
- Bloodwork through the PCP before 12/31 (section 11): apoB, Lp(a), total and free testosterone, ferritin, fasting insulin, CMP, CBC. Fallback if the PCP stalls past about Dec 1: DexaFit wellness panel ($400; has apoB, Lp(a), hs-CRP, A1c, TSH, vitamin D; no testosterone).

Scan-day protocol (repeat exactly each time):
- Week before: normal eating and training. Do not start or stop creatine or change carbs or sodium on purpose.
- Day before: normal dinner by about 8 PM, no alcohol, no unusually salty or large meal. Upper-body lifting is fine; if PT that morning leaves the knee more swollen than usual on scan morning, reschedule.
- Scan morning: wake 5:30, water only (normal amount), no food, no coffee. Withings weigh-in at home right after the bathroom (gives a BIA-to-DEXA offset). Tape waist at the navel and both thighs 6 inches above the kneecap. Metal-free clothes, nothing in pockets. Empty the bladder right before the scan.
- After: eat, then the Saturday ride. Ask for the full PDF with regional (per-leg, per-arm, trunk) results.

## 18. Training research integration (program v2.23, 2026-12-01) [stated unless tagged]

Program v2.25 (2026-12-06): the rehab rules live in the program notes (shown on /program, Rules); the knee-check back-off thresholds are in Settings, Knee check. See CURRENT_STATE.md 2026-12-07.

Program v2.26 (2026-12-11, one-time owner exception, live before Block 3 on 2026-12-28): MWF lifts regrouped so no pair shares the bench (leg extension + leg curl on the same attachment excepted); Incline Dumbbell Press and the separate Dead Hang (now a hang after the last Pull-Up set) removed; Dumbbell Skull Crusher replaced by standing overhead DB Tricep Extension; Bench Press 4 sets in Block 2; Block 2 Friday plyos cut to four drills; Block 3+ Dumbbell Row becomes Barbell Row (Pendlay) and the golf pair moves from Wednesday to Thursday Core; PT HEP (morning) and evening mobs continue daily from week 19; new lift-day warm-up (one check-off with PT HEP). Knee pain: morning pain above / at / below the kneecap; set pain above 3 or 3 rising mornings (above or below, ending above 2) hold leg loads, the latter with jump sets at 50% (replaces v2.25's "rising -> jumps off"). Session time projected from logged set times, warned past 85 min. Details: CURRENT_STATE.md 2026-12-11.

Program v2.27 (2026-12-12, owner unlock): the daily PT HEP and Block 2's fast drills are retired because lifts, plyos and walk-jogs now cover them. Kept: band TKE 1 x 15 per leg first on every lift day (end-range quad at low load, given the kneecap pain), a weekly extension check on Monday, snap-downs 2 x 5 on Block 2 Mondays (second landing day), forward step-down 2 x 8 per leg on Wednesday (eccentric quad and valgus control), and a second single-leg calf raise day on Friday (running prep). Evening mobs are patellar only, as needed.

Source: owner brief of 2026-12-01 (Galpin, Rusin, Gibala/Joyner, Stamatakis). Tags: [fact] from those sources, [computed] by code from live data, [inferred], [hypothesis].

**Leg asymmetry is the primary objective until return to sport.**
- Live L vs R [computed, LSI = L/R x 100]: DEXA leg lean 19.1 / 21.2 lb = 90.1% (9.9% apart); thigh girth 43 / 47 cm = 91.5% (11/08); crane 90° 521 / 574 N = 90.8% same day, 88.2% vs the right's best 591 N (11/22); single-leg extension 26 / 27 reps at 35 lb = 96.3%.
- Galpin bands [fact]: size (DEXA lean, girth) under 5% green, 5-10% yellow, over 10% red; function (strength, power, hops) under 10% green, 10-20% yellow, over 20% red. ACL return to sport: LSI 90%+ on quad strength and the hop battery [fact]; LSI overstates recovery when the right leg detrains [fact], so the knee screen also shows crane N per kg of body weight and the left as a % of the right's best.
- Volume: every single-leg lift already has +1 left set; Block 2 is L 36 vs R 28 sets a week = 129% [computed], above Galpin's +20% [fact]. The program page and the weekly review flag a logged week under 120%.
- [superseded v2.28, section 19] Cutting sports: the `cutting` gate keeps its 100% quad symmetry line and adds the hop battery at 90%+, plus PT and surgeon OK. Max-effort hop tests wait on the new `hop_battery` gate (PT clears).
- [superseded v2.28, section 19] Tests: crane monthly, single-leg extension weekly, thigh girth monthly, DEXA 2027-01-16 and 2027-04-16.

**Blocks.** The program already runs build/deload by post-op week: holiday deload week 18 (12/21), Block 3 weeks 19-21 (from 12/28), deload + test weeks 22 (1/18), 27 (2/22), 32 (3/29), taper + RTS battery 37-38 (5/3-5/16), RTS from week 39 (gate earliest 5/17). Dates corrected 2026-12-09 to the live week anchor (week 0 = 8/17); they were a week early. That is 3-4 build weeks per deload vs Galpin's 5:1 [fact]; kept, as the more conservative option during graft maturation. Deload = one set off (4 -> 3 = 75% volume [computed]) and no load increase, vs ~70% [fact]. Fixed plate steps (2.5 lb) exceed the +3%/week cap on light loads (2.5 / 35 = 7% [computed]); accepted.

**Lifting.** Order (program rules): readiness, warm-up, plyos/power, main pairs, accessories; Block 3 is 3-5 reps with a 180 s rest floor. Added: a six-step 10 min warm-up (Rusin [fact]), Wednesday Farmer Carry 3 x 40 s (DBs max 52.5 lb/hand = 57% of body weight [computed], so body weight x 30 s is out of reach; target 52.5 lb x 60 s [inferred]), the progression ladder for new or returning leg movements, extra left sets last. Rear delt fly stays in place of band face pulls (bands limited since 11/16).

**Conditioning** (section 5): Tue 4x4 at 85-95% HRmax [fact], Thu tempo, Sat long easy. Hard minutes (85%+ of max HR 192 = 163 bpm [computed]) are now stored per ride from the Watch heart rate series. Treadmill jog intervals stay rehab, not conditioning.

**Readiness.** The Today card adds a multi-day trend [fact, Galpin rules; thresholds inferred]: HRV more than 1 SD under or resting HR more than 1 SD over its own prior-30-day baseline (14+ values) is an off morning. One off morning: ignore. 3 in a row or 4 of the last 6: train lighter (drop a set or 5-10% load, no progression). 7 in a row, or HRV low + resting HR high + energy/soreness/stress worse for 3 mornings: restore day at about 50%. Soreness: 3/10 or less train, over 6 skip the group (existing soreness tap).

**Testing battery** [weeks superseded v2.28, section 19] (`/program/tests`): weeks 2026-12-21 (baseline, week 18 deload), 2027-03-29 (week 32 deload + test), 2027-06-21 (week 44, after the program blocks). Owner change 2026-12-09: baseline as early as possible on a deload week, matching the lift plan; the March week moved off a Power B build week. Settings `fitness_test_weeks` holds them. Added synced rows: resting HR 7-day median (under 60 target, 70 flag [inferred floor]) and Apple Watch VO2max (35 floor, 50 target [fact, brief]). Test order: body comp/movement, power, strength, endurance, VO2 last [fact].

**Movement screen protocol** (owner unlock 2026-12-09; source of truth `MOVEMENT_SCREEN_PROTOCOL` and `MOVEMENT_SCREEN_THRESHOLDS` in `packages/application/src/modules/program/movement-screen.ts`). Filmed on the test week's Monday, scored offline with `tools/movement-screen`, 0/1/3 logged by hand on `/program/tests`.
- Setup: phone on a tripod at hip height, about 3 m away, landscape, 60 fps if available; whole body plus about 30 cm of floor in frame; same spot and light every test week; side views with the left (operated) side to the camera; bodyweight only; 5 reps per clip, 2 sets per pattern for repeatability.
- Squat: bodyweight to a knee-height box (stays inside the to-90° limits; full depth needs PT), side and front. Knee at the bottom 100° or less, torso lean no more than 15° past the shin, heel rise 3% of leg length or less; front: each knee drifts in 10° or less, left minus right 5° or less.
- Hinge: bodyweight, dowel along the back, side. Torso 45° or more forward, knee 145° or more, shin within 10° of vertical. Flat back is an eye check.
- Push: push-up from the toes, side. Elbow 90° or less at the bottom, 160° or more at the top, shoulder-hip-ankle line 165° or more.
- Pull: chin-up (bench mount, right leg down), side. Nose at or above the hands at the top, elbow 160° or more in the hang, hip sway 15% of torso length or less.
- Score: 0 = pain (manual), 1 = any check out of range, 3 = all in range. Limits are untested on real clips [hypothesis]: single-camera angles carry about 5-10° of error. Trend the measured values, not just the score; a change smaller than the gap between the two sets is noise. Not a gate input. Ask PT about squat depth and the knee-drift limits.

**Daily and weekly.** [snacks habit retired v2.28, section 19] Exercise snacks 4-5 min on office days (habit; VILPA ~4.4 min/day linked to ~26-30% lower mortality [fact, Stamatakis]); weekly review "Week checks" card: 5-4-3-2-1 [fact, Galpin] with the app's day definitions [inferred], conditioning minutes vs ~120, hard minutes, HR recovery, L/R single-leg sets, snack days. Hydration about half body weight in oz a day (~91 oz [computed]) and ~6 oz every 15-20 min on rides. Sleep timing flag: a 6 PM lift of ~85 min ends about 7:30, about 2 h before the 9:30 bedtime, short of the ~6 h guidance [fact; computed]; not fixable without moving lifts.

**Fertility (trying to conceive since 2026-09).** No sauna or hot tub [fact, general]; no curcumin [hypothesis/anecdote]; no tongkat, fadogia or ashwagandha without a test-based reason [fact, Galpin]. None are in the current supplement list. Cold plunge is not a concern here.

## 19. Pre-Block-1 review (program v2.28, 2026-12-15) [owner decisions, in session]

Owner unlock: Nick answered a 48-question review one at a time and approved the full change set ("yeah"). Live data migration `20261215120000_program_v2_28_review.sql`. Next plan edits only at test-week reviews (1/18, 2/22, 3/29, 5/3), batched into one version; PT or surgeon instructions, safety holds and bug fixes any time. Supersedes earlier sections where they conflict.

**Knee and rehab**
- Kneecap pain (since ~12/9): PT says likely healing pain and is not concerned. Slow the ramp: leg extension tops at 20 reps before load rises, at most +2.5 lb a week (engine cap); barbell legs +5 lb a session (was +10); pain up to 3/10 during a set and back to baseline next morning is fine; log knee pain on every leg exercise (field highlighted when empty); hold a lift a week if the left misses reps twice.
- Gates `plyo_double`, `plyo_single`, `ke_full_range` recorded as PT-cleared (PT programmed hops 11/25). Retest single-leg sit-to-stand in the 12/21 deload week.
- Block 3 plyos at half sets weeks 19-20; full from week 21 if pain stays at 3/10 or less and settles by next morning.
- Symmetry gates use the left as a % of the right's best (same-day % shown for reference only).
- Cutting gate: quad 90%+ of the right's best, hop battery 90%+, ACL-RSI 65+, PT and surgeon OK; earliest 2027-08-17 (12 months). Was 100% quad symmetry, earliest 9 months. Owner goal: reinjury risk as close to zero as possible.
- Monthly knee battery (~20 min, one Sunday a month): crane both legs, single-leg leg extension, thigh girth, single-leg sit-to-stand, ACL-RSI. App shows what's due after 30 days. Weekly single-leg extension test retired.
- Golf: confirm with the surgeon after 12/22, then putting/chipping, half swings (lead foot flared 20-30°, soft lead knee) 2-3 weeks, 3/4, full. Lead-Leg Posting Drill at half speed until PT says otherwise. Golf scores stay outside the app.
- No 2027 events (triathlon, Hyrox, cutting sports before 8/17/2027 are out).

**Strength**
- Wednesday Good Morning swapped for Barbell RDL 3 x 6-8 from Block 3 (start ~95 lb, +10 lb a week). Friday SL DB RDL stays.
- Core moved into the lifts (2 exercises at the end of each M/W/F lift); Tue/Thu "Core (after ride)" sessions retired.
- Live block schedule kept (deload/test weeks 18, 22, 27, 32; taper 37-38), not 12-week blocks.

**Conditioning**
- Rides stay evenings until Mon 2027-01-04 (remote job start), then mornings; lift and Tue/Thu ride calendar times move to 6:30 AM on 1/3 by a scheduled task. Wake by 6:00.
- Thursday tempo 35-40 min kept. Zone 2 band 130-145 bpm until a lab CPET (February) sets it.
- Walk-jog: treadmill at home; stage 1 (1 min jog / 1 min walk x 6) Sundays from 12/20; Thursday walk-jog optional until the kneecap settles.
- Peloton 10-min test retest in the 1/18 test week, then every 6-8 weeks on test/deload weeks.
- Full fitness test weeks (Settings `fitness_test_weeks`): 2027-01-18, 2027-03-29, 2027-06-21. The 12/21 deload week keeps only the knee battery and sit-to-stand retest.

**Body composition and nutrition**
- No food logging. Track the daily weigh-in 7-day average and waist every 14 days.
- Weight flat (±0.25 lb a week) until the cut.
- Targets: 17.5% DEXA body fat and ALMI 8.70 by October 2027; January target "hold at or below 23%". Cut starts only when the left quad reaches 90% of the right's best, max 0.75 lb a week, paused if left crane force drops more than 5%.
- DEXA on demand: scan when progress is clear, and once before the cut.
- Lift-day mornings from 1/4: water, coffee outside with collagen + vitamin C and ~8 oz coconut water at 6:00, lift at 6:30, Huel + creatine shake (whole milk, coconut water) and supplements after. Non-lift days unchanged.

**Habits, supplements, recovery**
- Daily habits: steps, sunlight, protein 200 g, ROM check. Retired: exercise snacks, sheet wash. Foundation Training and mobility merge into one 10-min combo on non-lift mornings from 1/4.
- Steps: two 15-min walks a day (after lunch, after dinner or walk-and-talk); target 8,000.
- Supplements unchanged (none dropped; magnesium and glycine kept; Huel Black and Brazil nuts added to the list). The list is a reference, no daily ticks.
- Weekend wake within 45 min of the weekday target (dashboard flags drift).
- Cold plunge optional: 2-3x a week, 3-5 min, non-lift mornings, no target.
- Stay on Apple Watch.

**Health**
- Labs: first full panel with Dr. Mitra in January (nothing drawn yet). Ask for a CPET referral (February).
- Blood pressure: logged in Apple Health from the week of 12/21; the app ingests new readings (7-day average, AM/PM, flag at 130/80+). Old BP tracker stays as an archive.
- Longevity tests added to the battery: single-leg balance eyes closed (L/R) and max dead hang; sit-to-rise once kneeling is cleared.

## 20. Lift efficiency (program v2.29, 2026-12-17) [owner unlock, in session]

Lift days ran a median 92 min in Block 2 against a 60-min goal. v2.29 cuts time, not left-leg work. Block 3 rows only; later blocks wait for the 2027-01-18 review.
- Lift days: target 60 min, hard stop 65 (was 85/90).
- Rest floors: squat, bench, front squat, chin-up 150 s; close-grip bench, row, RDL 120 s; step-up and hip thrust 90 s. Isolation work rests about 60 s.
- Core and light work go inside heavy-lift rests: Mon side plank (squat), dead bug (bench); Wed Copenhagen with the farmer carry; Fri plank pull-through (front squat), posting drill (close-grip bench). Woodchop and Friday triceps removed.
- Sets: bench and row 4 -> 3; Mon triceps 4 -> 3; DB and hammer curls 4 -> 2 at RIR 1; rear delt fly, hip thrust, carry, Fri lateral raise 3 -> 2.
- Left leg unchanged: leg extension L 5 / R 3 (was 5/4), Fri leg curl L 4 / R 2 (was 4/3), Fri calf L 4 / R 2 (was 4/3).
- Per-leg work alternates left and right, the other leg's set is the rest, left first and last. One station per block; stage the next load during the last rest.

## 21. Slant board (program v2.30, 2026-12-18) [owner unlock, in session]

Owner bought a slant board and asked for it to be worked in where it makes sense.
- Warm-up step 2: ankle rocks standing toes-up on the board, knees forward over the toes. Same 1 min; nothing else in the warm-up or lifts changes.
- Not added: the heel-elevated goblet squat (its rows ended with Block 1, week 12); heels-up back or front squats (changes the main lifts and breaks comparison with tests).
- Waiting on PT: decline (Spanish) squat or decline step-down on the board. Both load the patellar tendon, which morning pain below the kneecap tracks. Ask at the next visit; if cleared, add at a test-week review.
