import Link from "next/link";
import type {
  AdherenceSnapshot,
  ProgramSessionView,
  ProgramToday,
} from "../types";
import { AdherenceBanners, Scorecard, StreakLine, WeekLine } from "./adherence";
import { STATUS_LABEL, dayShort } from "../helpers";
import { KneeCheckPanel } from "./knee-check-panel";
import { SorenessPanel } from "./soreness-panel";
import { ColdPlungePanel } from "./cold-plunge-panel";
import { MakeUpControl } from "./make-up-control";
import { SkipControl } from "./session-outcome-controls";
import { CheckOffControl } from "./check-off-control";
import { SessionTimeLine, WarmUpBlock } from "./warm-up-block";
import {
  RIDE_KIND_LABEL,
  rideGoalLines,
  type WalkJogAdvice,
} from "@fitness-app/application";

/** "Oct 26" from YYYY-MM-DD, without timezone drift. */
function formatMonthDay(isoDate: string) {
  return new Date(`${isoDate}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Walk-jog: the session's own description (ladder, pace, surface, notes),
 * the stage to run next on the shared Sunday/Thursday ladder, and this
 * week's run minutes. Stays up after the check so the next stage shows.
 */
function WalkJogDetail({
  session,
  advice,
  runMinutesThisWeek,
}: {
  session: Pick<ProgramSessionView, "structure" | "notes" | "checkedOff">;
  advice: WalkJogAdvice | null;
  runMinutesThisWeek: number | null;
}) {
  return (
    <div className="mt-0.5 space-y-0.5 text-xs">
      {advice ? (
        <p className="font-medium text-ink/80">
          {session.checkedOff
            ? advice.action === "rest"
              ? "Logged. Next stage is set by the next morning's knee check."
              : `Ran: ${advice.structure}. Next stage is set by the next morning's knee check.`
            : walkJogLine(advice)}
        </p>
      ) : null}
      {session.structure ? (
        <p className="text-ink/60">{session.structure}</p>
      ) : null}
      {session.notes ? <p className="text-ink/60">{session.notes}</p> : null}
      {runMinutesThisWeek != null ? (
        <p className="text-ink/60">
          This week: {Math.round(runMinutesThisWeek * 10) / 10} min run
        </p>
      ) : null}
    </div>
  );
}

/** Red flags (v2.25 rehab rules): who to call, always on the knee check. */
function RedFlagCard({
  contact,
}: {
  contact: { name: string; phone: string | null };
}) {
  return (
    <div className="rounded-2xl border border-ember/40 bg-white px-4 py-3 text-xs leading-5 text-ink/80">
      <p className="font-semibold text-ember">
        Call {contact.name}:{" "}
        {contact.phone ? (
          <a
            href={`tel:${contact.phone.replace(/[^\d+]/g, "")}`}
            className="underline"
          >
            {contact.phone}
          </a>
        ) : (
          <Link href="/settings" className="underline">
            add number in Settings
          </Link>
        )}
      </p>
      <p className="mt-0.5">
        Giving way, catching or locking · sudden large swelling · calf pain or
        swelling · new sharp joint-line pain.
      </p>
    </div>
  );
}

function walkJogLine(advice: WalkJogAdvice) {
  if (advice.action === "rest") {
    return `Rest from running (bike instead). Back on ${advice.resumeOn}.`;
  }
  const minutes =
    advice.runMinutesMin === advice.runMinutesMax
      ? `${advice.runMinutesMin}`
      : `${advice.runMinutesMin}–${advice.runMinutesMax}`;
  return `${minutes} min running: ${advice.structure}. ${advice.reason}`;
}

export function rideLine(session: Pick<ProgramSessionView, "ride">) {
  const ride = session.ride;
  if (!ride) return null;
  const minutes =
    ride.minutesMin != null && ride.minutesMax != null
      ? ride.minutesMin === ride.minutesMax
        ? `${ride.minutesMin} min`
        : `${ride.minutesMin}–${ride.minutesMax} min`
      : null;
  const kind = RIDE_KIND_LABEL[ride.kind];
  return [kind, minutes].filter(Boolean).join(", ");
}

export function ProgramHeaderLine({
  today,
  compact = false,
}: {
  today: ProgramToday;
  /** One line: week and block only. */
  compact?: boolean;
}) {
  const { header } = today;
  return (
    <>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-pine">
        Week {header.week}
        {header.blockName ? ` · ${header.blockName}` : ""}
        {header.isDeload && compact ? " · Deload" : ""}
      </p>
      {!compact && header.nextBlock ? (
        <p className="mt-0.5 text-xs text-ink/60">
          Next block starts {formatMonthDay(header.nextBlock.date)} (
          {header.nextBlock.name})
        </p>
      ) : null}
      {!compact && (header.repScheme || header.isDeload) ? (
        <p className="mt-0.5 text-xs text-ink/60">
          {header.isDeload ? "Deload: one set fewer, no load increases. " : ""}
          {header.repScheme ?? ""}
        </p>
      ) : null}
    </>
  );
}

/** Logged today, or still to do (no skip or stop logged). */
export function isDone(session: Pick<ProgramSessionView, "completion">) {
  return session.completion === "done";
}

function isPending(
  session: Pick<ProgramSessionView, "completion" | "outcome" | "visible">,
) {
  return session.visible && !session.outcome && session.completion === "today";
}

/** Session list for one day; hidden sessions and exercises greyed with why. */
export function ProgramSessionList({
  sessions,
  testDayUrl,
  showExercises,
  date,
  walkJog = null,
  runMinutesThisWeek = null,
  controls = false,
  loggedLiftId = null,
  liftTargetMinutes,
}: {
  sessions: ProgramSessionView[];
  testDayUrl: string | null;
  showExercises: boolean;
  date: string;
  walkJog?: WalkJogAdvice | null;
  /** Today only: running minutes this program week. */
  runMinutesThisWeek?: number | null;
  /** Show Skip on today's sessions. */
  controls?: boolean;
  loggedLiftId?: string | null;
  /** Lift-day time target the estimate warns past (85 min). */
  liftTargetMinutes?: number;
}) {
  if (sessions.length === 0) {
    return <p className="text-sm text-ink/60">Nothing planned.</p>;
  }
  return (
    <ul className="space-y-3">
      {sessions.map((s) => {
        const done = isDone(s);
        return (
          <li key={s.id} className={s.visible ? "" : "opacity-55"}>
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <span className="text-sm font-semibold text-ink">
                {s.name}
                {s.isOptional ? (
                  <span className="font-normal text-ink/60"> (optional)</span>
                ) : null}
                {s.upperTemplateName ? (
                  <span className="font-normal text-ink/60">
                    {" "}
                    then {s.upperTemplateName}
                  </span>
                ) : null}
              </span>
              {done ? (
                s.type === "lift" && loggedLiftId ? (
                  <Link
                    href={`/strength/${loggedLiftId}`}
                    className="inline-flex h-11 items-center rounded-full bg-pine/10 px-4 text-xs font-semibold text-pine"
                  >
                    ✓ Done · View
                  </Link>
                ) : (
                  <span className="rounded-full bg-pine/10 px-3 py-1 text-xs font-semibold text-pine">
                    ✓ Done
                  </span>
                )
              ) : s.blockLogId ? (
                <Link
                  href={`/strength/${s.blockLogId}`}
                  className="inline-flex h-11 items-center rounded-full bg-pine/10 px-4 text-xs font-semibold text-pine"
                >
                  ✓ Done · View
                </Link>
              ) : s.checkable && s.checkedOff ? (
                controls ? (
                  <CheckOffControl sessionId={s.id} date={date} checked />
                ) : (
                  <span className="rounded-full bg-pine/10 px-3 py-1 text-xs font-semibold text-pine">
                    ✓ Done
                  </span>
                )
              ) : controls && s.visible && s.type !== "rest" ? (
                <span className="inline-flex flex-wrap items-center">
                  {s.logHref && !s.outcome ? (
                    <Link
                      href={s.logHref}
                      className="mr-2 inline-flex h-11 items-center rounded-full bg-pine px-5 text-sm font-semibold text-white"
                    >
                      Start
                    </Link>
                  ) : null}
                  {s.checkable && !s.outcome ? (
                    <span className="mr-2">
                      <CheckOffControl
                        sessionId={s.id}
                        date={date}
                        checked={false}
                        run={
                          s.type === "walk_jog"
                            ? {
                                runMinutes: walkJog?.runMinutesMax ?? null,
                                walkMinutes: walkJog?.walkMinutes ?? null,
                              }
                            : null
                        }
                      />
                    </span>
                  ) : null}
                  {s.type !== "test" ? (
                    <SkipControl session={s} date={date} />
                  ) : null}
                </span>
              ) : null}
              {s.type === "test" && testDayUrl ? (
                <a
                  href={testDayUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-11 items-center text-xs font-semibold text-pine underline"
                >
                  Open PT Tracker
                </a>
              ) : null}
            </div>
            {!s.visible && s.hiddenReason ? (
              <p className="text-xs text-ink/60">{s.hiddenReason}</p>
            ) : null}
            {s.visible && s.type === "walk_jog" ? (
              <WalkJogDetail
                session={s}
                advice={walkJog}
                runMinutesThisWeek={runMinutesThisWeek}
              />
            ) : null}
            {s.visible && !done ? (
              <>
                {s.structure && s.type !== "walk_jog" ? (
                  <p className="text-xs text-ink/60">{s.structure}</p>
                ) : null}
                {rideLine(s) ? (
                  <p className="text-xs text-ink/70">{rideLine(s)}</p>
                ) : s.estimatedMinutes != null ? (
                  <SessionTimeLine
                    minutes={s.estimatedMinutes}
                    overBudget={s.overBudget}
                    calibrated={s.estimateCalibrated}
                    targetMinutes={liftTargetMinutes}
                  />
                ) : null}
                {s.pairingWarnings?.map((w) => (
                  <p key={w} className="text-xs font-medium text-ember">
                    {w}
                  </p>
                ))}
                {s.ride?.structure ? (
                  <p className="text-xs text-ink/60">{s.ride.structure}</p>
                ) : null}
                {s.ride?.goals ? (
                  <ul className="space-y-0.5 text-xs text-ink/70">
                    {rideGoalLines(s.ride.goals, s.ride.kind).map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                ) : s.ride?.target ? (
                  <p className="text-xs text-ink/70">{s.ride.target}</p>
                ) : null}
                {s.ride?.finisher ? (
                  <p className="text-xs text-ink/70">{s.ride.finisher}</p>
                ) : null}
                {s.ride?.cooldown ? (
                  <p className="text-xs text-ink/60">
                    {[s.ride.cooldown, s.ride.hydration]
                      .filter(Boolean)
                      .join(" ")}
                  </p>
                ) : null}
                {s.ride?.note ? (
                  <p className="text-xs font-medium text-ember">
                    {s.ride.note}
                  </p>
                ) : null}
                {s.legBlockReplaced ? (
                  <p className="mt-1 text-xs font-medium text-ember">
                    Leg block today: ROM + easy walk. Upper still runs.
                  </p>
                ) : null}
              </>
            ) : null}
            {showExercises && s.visible && !s.legBlockReplaced ? (
              <ul className="mt-1.5 space-y-1">
                {s.exercises.map((e) => {
                  const off =
                    e.status === "locked" || e.status === "readiness_hidden";
                  return (
                    <li
                      key={`${s.id}-${e.name}`}
                      className={`flex flex-wrap justify-between gap-x-2 text-xs ${off ? "text-ink/40" : "text-ink/75"}`}
                    >
                      <span className="min-w-0">
                        {e.superset ? (
                          <span className="mr-1 font-semibold tabular-nums text-ink/60">
                            {e.superset}
                          </span>
                        ) : null}
                        {e.name}
                        {STATUS_LABEL[e.status] ? (
                          <span className="ml-1.5 rounded-full border border-ink/15 px-1.5 py-px text-[0.65rem] uppercase tracking-wide">
                            {STATUS_LABEL[e.status]}
                          </span>
                        ) : null}
                      </span>
                      <span className="tabular-nums">
                        {off ? e.lockedReason : e.prescription}
                      </span>
                      {e.cue && !off ? (
                        <span className="w-full text-[0.7rem] text-ink/50">
                          {e.cue}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

type ProgramTodayCardProps = {
  today: ProgramToday;
  /** This week's banners (and, on /program, the scorecard); null hides them. */
  snapshot?: AdherenceSnapshot | null;
  /** The program page shows exercise detail; the dashboard keeps it short. */
  detailed?: boolean;
};

/**
 * Today's program. The dashboard version answers one question, what is left
 * today: a session reads Done once it is logged and its buttons go away.
 */
export function ProgramTodayCard({
  today,
  detailed = false,
  snapshot = null,
}: ProgramTodayCardProps) {
  const isSunday = new Date(`${today.today}T12:00:00Z`).getUTCDay() === 0;
  const lift = today.sessions.find((s) => s.type === "lift" && s.visible);
  const ride = today.sessions.find((s) => s.type === "peloton" && s.visible);
  const liftPending = lift != null && isPending(lift);
  const ridePending = ride != null && isPending(ride);
  const tracked = today.sessions.filter((s) => s.scheduled);
  const allDone = tracked.length > 0 && tracked.every(isDone);
  const sleepLow =
    today.sleepAverageHours != null &&
    today.sleepAverageHours < today.sleepMinHours;
  return (
    <section className="space-y-4 rounded-[1.75rem] border border-ink/10 bg-white p-5 shadow-panel sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <ProgramHeaderLine today={today} compact={!detailed} />
          <h2 className="mt-1 font-display text-lg text-ink">
            {allDone ? "Today: done" : "Today"}
          </h2>
        </div>
        {!detailed ? (
          <Link
            href="/program"
            className="shrink-0 text-sm font-semibold text-pine"
          >
            Program →
          </Link>
        ) : null}
      </div>

      {/* Once the lift is logged the check has done its job. */}
      {lift && isDone(lift) && today.kneeCheck ? null : (
        <KneeCheckPanel
          date={today.today}
          check={today.kneeCheck}
          status={today.kneeStatus}
          required={liftPending}
        />
      )}

      {today.kneeFlags.length > 0 ? (
        <ul className="space-y-1 rounded-2xl border border-ember/30 bg-ember/10 px-4 py-3 text-xs leading-5 text-ink/80">
          {today.kneeFlags.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}

      <RedFlagCard contact={today.redFlag} />

      {lift && isDone(lift) ? null : (
        <SorenessPanel
          date={today.today}
          level={today.soreness.level}
          guidance={today.soreness.guidance}
        />
      )}

      <ColdPlungePanel
        date={today.today}
        done={today.coldPlunge.done}
        liftDay={today.coldPlunge.liftDay}
      />

      {today.liftBreak && liftPending ? (
        <div className="rounded-2xl border border-ember/30 bg-ember/10 px-4 py-3 text-xs text-ink/80">
          <p className="font-semibold text-ink">
            First lift back:{" "}
            {today.liftBreak.atLeast
              ? "a week or more"
              : `${today.liftBreak.days} days`}{" "}
            since your last lift.
          </p>
          <p className="mt-0.5">
            Use your last loads today, even if the logger suggests more; add
            weight from the next session. Stop a set 2 reps short of failure.
          </p>
        </div>
      ) : null}

      {today.testWeek ? (
        <div className="rounded-2xl border border-pine/25 bg-pine/5 px-4 py-3 text-xs text-ink/75">
          <p className="font-semibold text-ink">Fitness test week</p>
          <p className="mt-0.5">
            {today.testWeek.label ?? "No test today."}{" "}
            <Link href="/program/tests" className="font-semibold text-pine">
              Log tests →
            </Link>
          </p>
        </div>
      ) : today.retest ? (
        <p className="rounded-2xl border border-ink/10 bg-sand/60 px-4 py-2 text-xs text-ink/75">
          Monthly retest: {today.retest.label} is your weakest area (
          {today.retest.pctOfTarget}% of target).{" "}
          <Link href="/program/tests" className="font-semibold text-pine">
            Tests →
          </Link>
        </p>
      ) : null}

      {detailed && liftPending ? <WarmUpBlock today={today} /> : null}

      {snapshot ? <WeekLine snapshot={snapshot} /> : null}
      {snapshot ? <AdherenceBanners snapshot={snapshot} /> : null}

      {today.makeUps.map((m) => (
        <div
          key={`${m.sessionId}-${m.date}`}
          className="flex items-center justify-between gap-3 rounded-2xl border border-pine/25 bg-pine/5 px-4 py-3"
        >
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-ink">
              {m.pendingOn ? "Make-up today" : "Missed"}{" "}
              {dayShort(new Date(`${m.date}T12:00:00Z`).getUTCDay())}: {m.name}
            </p>
            <p className="text-xs text-ink/60">
              {m.pendingOn
                ? "The ride you log or sync today counts for that day."
                : (m.warning ??
                  (m.kind === "lift"
                    ? "No lift today, so you can make it up."
                    : "No ride today, so you can make it up."))}
            </p>
          </div>
          <MakeUpControl
            kind={m.kind}
            sessionId={m.sessionId}
            date={m.date}
            href={m.href}
            pending={m.pendingOn != null}
            variant="button"
          />
        </div>
      ))}

      {today.showGoBackWeek ? (
        <div
          role="alert"
          className="rounded-2xl border border-ember/40 bg-ember/15 px-4 py-3 text-sm text-ember"
        >
          <p className="font-semibold">
            {today.kneeOffStreak} knee-off days in a row.
          </p>
          <p className="mt-0.5 text-ink/80">
            Go back one week on leg loads; tell PT.
          </p>
        </div>
      ) : null}

      {sleepLow && liftPending ? (
        <p className="rounded-2xl border border-ink/10 bg-sand/60 px-4 py-2 text-xs text-ink/75">
          Sleep averaged {today.sleepAverageHours?.toFixed(1)} h: no load
          increases until it is back to {today.sleepMinHours} h.
        </p>
      ) : null}

      {today.quadDrop && liftPending ? (
        <p className="rounded-2xl border border-ember/30 bg-ember/10 px-4 py-2 text-xs text-ink/80">
          Left quad down {today.quadDrop.dropN} N on the {today.quadDrop.date}{" "}
          crane test: hold leg loads. Check sleep, swelling and load.
        </p>
      ) : null}

      <ProgramSessionList
        sessions={today.sessions}
        testDayUrl={today.testDayUrl}
        showExercises={detailed}
        date={today.today}
        walkJog={today.walkJog}
        runMinutesThisWeek={today.runMinutesThisWeek}
        loggedLiftId={today.loggedLiftId}
        liftTargetMinutes={today.liftTargetMinutes}
        controls
      />

      {detailed && snapshot ? (
        <div className="space-y-1.5">
          <Scorecard adherence={snapshot.adherence} inProgress />
          <StreakLine snapshot={snapshot} />
        </div>
      ) : null}

      {isSunday ? (
        <div className="grid gap-2">
          <Link
            href="/program/knee"
            className="inline-flex h-11 w-full items-center justify-center rounded-full border border-pine/30 px-5 text-sm font-semibold text-pine"
          >
            Sunday test: single-leg leg extension
          </Link>
          <Link
            href="/program/review"
            className="inline-flex h-11 w-full items-center justify-center rounded-full bg-pine px-5 text-sm font-semibold text-white"
          >
            Sunday review
          </Link>
        </div>
      ) : null}

      {liftPending || ridePending ? (
        <div className="flex flex-wrap items-center gap-2">
          {liftPending ? (
            <Link
              href="/strength"
              className="inline-flex h-11 items-center justify-center rounded-full bg-pine px-5 text-sm font-semibold text-white"
            >
              Start lift
            </Link>
          ) : null}
          {ridePending ? (
            <Link
              href="/cardio"
              className="inline-flex h-11 items-center justify-center rounded-full border border-ink/15 px-5 text-sm font-semibold text-ink"
            >
              Log ride
            </Link>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
