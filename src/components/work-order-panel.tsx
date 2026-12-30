import { CustomerNotesPanel } from "@/components/customer-notes";
import { useMutation, useQuery } from "@tanstack/react-query";
import { InvoicePanel } from "@/components/invoice-panel";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { money, shortDate, shortDateTime } from "@/lib/housefile/format";
import {
  addWorker,
  createNextVisit,
  createWorkOrder,
  getWorkOrderForProposal,
  getVisitSeries,
  listWorkers,
  setVisitCount,
  reopenWorkOrderFn,
  sendWorkOrderToJobNimbus,
  updateWorkOrder,
  updateWorkOrderActualTime,
  updateWorkOrderStatus,
} from "@/lib/housefile/server";
import {
  JOBNIMBUS_TYPE_INFO,
  JOBNIMBUS_WORK_ORDER_TYPES,
  type JobNimbusPanelInfo,
  type JobNimbusWorkOrderType,
} from "@/lib/housefile/jobnimbus";
import {
  isReopenedWorkOrder,
  visitLabel,
  isValidAssigneeEmail,
  nextWorkOrderStatuses,
  workOrderNumberLabel,
  workOrderStatusLabel,
  type WorkOrderPublicStatus,
  type WorkOrderStatus,
} from "@/lib/housefile/work-orders";

export function WorkOrderBadge({ status }: { status: WorkOrderStatus }) {
  const variant =
    status === "complete"
      ? "muted"
      : status === "cancelled"
        ? "outline"
        : status === "in_progress"
          ? "warning"
          : "default";
  return <Badge variant={variant}>{workOrderStatusLabel(status)}</Badge>;
}

/** Read-only line for homeowners and property managers. No notes, no assignee. */
export function WorkOrderStatusLine({ workOrder }: { workOrder: WorkOrderPublicStatus }) {
  const when = workOrder.start_date
    ? workOrder.end_date && workOrder.end_date !== workOrder.start_date
      ? `${shortDate(workOrder.start_date)} – ${shortDate(workOrder.end_date)}`
      : shortDate(workOrder.start_date)
    : null;
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
      <span>Work order {workOrderNumberLabel(workOrder.number)}</span>
      <WorkOrderBadge status={workOrder.status} />
      {when ? <span>{when}</span> : null}
    </p>
  );
}

const OTHER_EMAIL = "__other__";
const ADD_WORKER = "__add__";

/**
 * Assignee picker: saved workers (Name (email)), the current assignee even if
 * it isn't saved yet, "Other email" to type one, and an inline "+ Add worker"
 * form that saves the worker to the shop and selects them right away.
 */
function WorkerPicker({
  id,
  value,
  onChange,
  disabled = false,
}: {
  id: string;
  value: string;
  onChange: (email: string) => void;
  disabled?: boolean;
}) {
  const workersQ = useQuery({ queryKey: ["shop-workers"], queryFn: () => listWorkers() });
  const workers = workersQ.data?.workers ?? [];
  const ready = workersQ.data?.ready ?? true;
  const [other, setOther] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newEmail, setNewEmail] = useState("");

  const current = value.trim().toLowerCase();
  const saved = workers.some((w) => w.email === current);
  const unsavedCurrent = current && !saved ? current : null;
  const showOtherInput = other || !ready || Boolean(unsavedCurrent);
  const selectValue = other ? OTHER_EMAIL : current;

  const add = useMutation({
    mutationFn: () =>
      addWorker({ data: { name: newName, email: newEmail } }),
    onSuccess: (w) => {
      toast.success(`${w.name} saved to your workers`);
      onChange(w.email);
      setOther(false);
      setAdding(false);
      setNewName("");
      setNewEmail("");
      void workersQ.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save worker"),
  });
  const newEmailOk = newEmail.trim() !== "" && isValidAssigneeEmail(newEmail);

  return (
    <div className="space-y-2">
      <select
        id={id}
        className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
        value={selectValue}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value;
          if (v === ADD_WORKER) {
            setAdding(true);
            return;
          }
          if (v === OTHER_EMAIL) {
            setOther(true);
            return;
          }
          setOther(false);
          onChange(v);
        }}
      >
        <option value="">Unassigned</option>
        {workers.map((w) => (
          <option key={w.id} value={w.email}>
            {w.name} ({w.email})
          </option>
        ))}
        {unsavedCurrent ? <option value={unsavedCurrent}>{unsavedCurrent} (not saved)</option> : null}
        <option value={OTHER_EMAIL}>Other email…</option>
        {!disabled && ready ? <option value={ADD_WORKER}>+ Add worker…</option> : null}
      </select>
      {showOtherInput ? (
        <Input
          aria-label="Assignee email"
          type="email"
          inputMode="email"
          autoComplete="off"
          placeholder="crew@example.com"
          value={value}
          disabled={disabled}
          maxLength={254}
          aria-invalid={!isValidAssigneeEmail(value)}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : null}
      {!disabled && !adding && ready ? (
        <button
          type="button"
          className="text-xs font-medium text-primary underline underline-offset-4"
          onClick={() => setAdding(true)}
        >
          + Add worker
        </button>
      ) : null}
      {!ready ? (
        <p className="text-xs text-muted-foreground">Saved workers aren’t available yet. Type the worker’s email.</p>
      ) : null}
      {adding && !disabled ? (
        <div className="space-y-2 rounded-lg bg-muted/60 p-3">
          <p className="text-xs font-semibold tracking-wide uppercase">Add worker</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label="Worker name"
              placeholder="Name"
              value={newName}
              maxLength={120}
              onChange={(e) => setNewName(e.target.value)}
            />
            <Input
              aria-label="Worker email"
              type="email"
              inputMode="email"
              placeholder="worker@example.com"
              value={newEmail}
              maxLength={254}
              aria-invalid={newEmail.trim() !== "" && !newEmailOk}
              onChange={(e) => setNewEmail(e.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={add.isPending || !newName.trim() || !newEmailOk}
              onClick={() => add.mutate()}
            >
              {add.isPending ? "Saving…" : "Save worker"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Gutters Plus / Painting Plus only: send this work order to JobNimbus.
 * Renders the synced badge once it has been sent, so it can't be sent twice.
 */
function JobNimbusSection({
  workOrderId,
  info,
  onSynced,
}: {
  workOrderId: string;
  info: JobNimbusPanelInfo;
  onSynced: () => void;
}) {
  const [type, setType] = useState<JobNimbusWorkOrderType>(info.jobNimbusDefaultType);
  const send = useMutation({
    mutationFn: () => sendWorkOrderToJobNimbus({ data: { workOrderId, type } }),
    onSuccess: (r) => {
      const label = r.jobNimbus.number ? `WO #${r.jobNimbus.number}` : "work order";
      toast.success(r.alreadySynced ? `Already in JobNimbus (${label})` : `Sent to JobNimbus (${label})`);
      if (r.assigneeNote) toast.message(r.assigneeNote);
      onSynced();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not send to JobNimbus"),
  });

  if (!info.jobNimbusEnabled) return null;

  if (info.jobNimbus) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-3 text-sm">
        <Badge variant="muted">
          Sent to JobNimbus{info.jobNimbus.number ? ` · WO #${info.jobNimbus.number}` : ""}
        </Badge>
        {info.jobNimbus.synced_at ? (
          <span className="text-muted-foreground">{shortDateTime(info.jobNimbus.synced_at)}</span>
        ) : null}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-border p-3">
      <h3 className="text-sm font-semibold">JobNimbus</h3>
      {!info.jobNimbusReady ? (
        <p className="mt-1 text-sm text-muted-foreground">
          Sending to JobNimbus will be available after the next production deploy.
        </p>
      ) : (
        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="space-y-1 sm:w-56">
            <Label htmlFor="wo-jobnimbus-type">JobNimbus work order type</Label>
            <select
              id="wo-jobnimbus-type"
              className="flex h-9 w-full rounded-md border border-input bg-card px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:opacity-50"
              value={type}
              disabled={send.isPending}
              onChange={(e) => setType(e.target.value as JobNimbusWorkOrderType)}
            >
              {JOBNIMBUS_WORK_ORDER_TYPES.map((t) => (
                <option key={t} value={t}>
                  {JOBNIMBUS_TYPE_INFO[t].label}
                </option>
              ))}
            </select>
          </div>
          <Button type="button" size="sm" disabled={send.isPending} onClick={() => send.mutate()}>
            {send.isPending ? "Sending…" : "Send to JobNimbus"}
          </Button>
        </div>
      )}
    </div>
  );
}

const ACTION_LABEL: Record<WorkOrderStatus, string> = {
  scheduled: "Scheduled",
  in_progress: "Start work",
  complete: "Mark job complete",
  cancelled: "Cancel work order",
};

/**
 * Service rider / maintenance plan: shows each visit's work order ("1 of 3"),
 * lets the shop set the contract's number of visits, and creates the next
 * visit's work order when the shop asks (never automatic).
 */
function VisitSeriesBar({
  series,
  currentId,
  onSelect,
  draft,
  setDraft,
  onSaveCount,
  savingCount,
  onCreateNext,
  creatingNext,
}: {
  series: { ready: boolean; visitCount: number | null; visits: { id: string; number: number; visit_index: number; status: string }[] };
  currentId: string | null;
  onSelect: (id: string) => void;
  draft: string;
  setDraft: (v: string) => void;
  onSaveCount: () => void;
  savingCount: boolean;
  onCreateNext: () => void;
  creatingNext: boolean;
}) {
  if (!series.ready) return null;
  const total = series.visitCount;
  const maxIndex = Math.max(0, ...series.visits.map((v) => v.visit_index));
  const canCreateNext = Boolean(total && total > 1 && series.visits.length > 0 && maxIndex < total);
  const isSeries = Boolean((total && total > 1) || series.visits.length > 1);
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-muted/60 p-3 text-sm">
      {isSeries ? (
        <span className="font-medium">Visits:</span>
      ) : (
        <span className="text-muted-foreground">Service rider / maintenance plan?</span>
      )}
      {series.visits.map((v) => (
        <Button
          key={v.id}
          type="button"
          size="sm"
          variant={v.id === currentId ? "default" : "outline"}
          onClick={() => onSelect(v.id)}
        >
          {visitLabel(v.visit_index, total) ?? `Visit ${v.visit_index}`} · {workOrderNumberLabel(v.number)} ·{" "}
          {workOrderStatusLabel(v.status as WorkOrderStatus)}
        </Button>
      ))}
      {canCreateNext ? (
        <Button type="button" size="sm" variant="outline" disabled={creatingNext} onClick={onCreateNext}>
          {creatingNext ? "Creating…" : `Create visit ${maxIndex + 1} of ${total} work order`}
        </Button>
      ) : null}
      <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
        Visits on this contract
        <Input
          aria-label="Visits on this contract"
          type="number"
          min={1}
          max={52}
          className="h-8 w-16"
          placeholder={total ? String(total) : ""}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <Button type="button" size="sm" variant="ghost" disabled={savingCount || draft.trim() === ""} onClick={onSaveCount}>
          Save
        </Button>
      </label>
    </div>
  );
}

/** Shop view: see and update the WO for one sold estimate. */
/** Start date + time plus one hour, rolling to the next day after 11 PM. */
/** True when a saved end is not the automatic one-hour span, so later start edits should not overwrite it. */
function endDiffersFromOneHour(startDate: string, startTime: string, endDate: string, endTime: string): boolean {
  if (!startDate || !startTime) return Boolean(endDate && startDate && endDate !== startDate);
  if (!endTime && (!endDate || endDate === startDate)) return false;
  const plus = plusOneHour(startDate, startTime);
  return (endDate || startDate) !== plus.date || (endTime || "") !== plus.time;
}

function plusOneHour(date: string, time: string): { date: string; time: string } {
  const [h, m] = time.split(":").map(Number) as [number, number];
  const endMinutes = h * 60 + m + 60;
  const d = new Date(date + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + Math.floor(endMinutes / 1440));
  const mins = endMinutes % 1440;
  return {
    date: d.toISOString().slice(0, 10),
    time: String(Math.floor(mins / 60)).padStart(2, "0") + ":" + String(mins % 60).padStart(2, "0"),
  };
}

export function WorkOrderPanel({
  proposalId,
  proposalStatus,
  onChanged,
}: {
  proposalId: string;
  proposalStatus: string;
  onChanged?: () => void;
}) {
  const sold = proposalStatus === "accepted" || proposalStatus === "completed";
  // Service rider series: which visit's work order is shown (null = visit 1).
  const [selectedVisitId, setSelectedVisitId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["work-order", proposalId, selectedVisitId],
    queryFn: () => getWorkOrderForProposal({ data: { proposalId, workOrderId: selectedVisitId } }),
    enabled: sold,
  });
  const seriesQ = useQuery({
    queryKey: ["visit-series", proposalId],
    queryFn: () => getVisitSeries({ data: proposalId }),
    enabled: sold,
  });
  const bundle = q.data ?? null;
  const wo = bundle?.workOrder ?? null;

  const [assignee, setAssignee] = useState("");
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("");
  // End date follows the start date until the shop sets a different end date.
  const [endEdited, setEndEdited] = useState(false);
  const [notes, setNotes] = useState("");
  const [showPrices, setShowPrices] = useState(true);
  useEffect(() => {
    setAssignee(wo?.assignee_email ?? "");
    setStartDate(wo?.start_date ?? "");
    setStartTime(wo?.start_time ?? "");
    setEndDate(wo?.end_date ?? "");
    setEndTime(wo?.end_time ?? "");
    setEndEdited(endDiffersFromOneHour(wo?.start_date ?? "", wo?.start_time ?? "", wo?.end_date ?? "", wo?.end_time ?? ""));
    setNotes(wo?.notes ?? "");
    setShowPrices(wo ? wo.show_prices !== false : true);
    // Reset the form only when the saved WO changes, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wo?.id, wo?.updated_at]);
  const emailOk = isValidAssigneeEmail(assignee);
  const datesOk = !startDate || !endDate || endDate >= startDate;

  const refresh = () => {
    void q.refetch();
    void seriesQ.refetch();
    onChanged?.();
  };
  const [visitCountDraft, setVisitCountDraft] = useState("");
  const saveVisits = useMutation({
    mutationFn: () =>
      setVisitCount({
        data: { proposalId, visitCount: visitCountDraft.trim() === "" ? null : Number(visitCountDraft) },
      }),
    onSuccess: () => {
      toast.success("Visits saved");
      setVisitCountDraft("");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save visits"),
  });
  const nextVisit = useMutation({
    mutationFn: () => createNextVisit({ data: { proposalId } }),
    onSuccess: (r) => {
      toast.success(`Visit ${r.visitIndex} work order created`);
      setSelectedVisitId(r.workOrderId);
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not create the next visit"),
  });
  const create = useMutation({
    mutationFn: () =>
      createWorkOrder({
        data: {
          proposalId,
          patch: {
            assigneeEmail: assignee.trim().toLowerCase() || null,
            startDate: startDate || null,
            startTime: startTime || null,
            endDate: endDate || startDate || null,
            endTime: endTime || null,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Work order ready");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not open work order"),
  });
  const move = useMutation({
    mutationFn: async (status: WorkOrderStatus) => {
      // Optional: keep any date/time edits made before marking the job complete.
      if (status === "complete" && wo && scheduleChanged()) {
        if (!datesOk) throw new Error("End date can’t be before the start date.");
        await updateWorkOrderActualTime({ data: { workOrderId: wo.id, patch: schedulePatch() } });
      }
      return updateWorkOrderStatus({ data: { workOrderId: wo!.id, status } });
    },
    onSuccess: (r) => {
      toast.success(`Work order ${workOrderStatusLabel(r.status).toLowerCase()}`);
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not update status"),
  });
  const reopen = useMutation({
    mutationFn: () => reopenWorkOrderFn({ data: { workOrderId: wo!.id } }),
    onSuccess: () => {
      toast.success("Work order reopened");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not reopen work order"),
  });
  const schedulePatch = () => ({
    startDate: startDate || null,
    startTime: startTime || null,
    endDate: endDate || startDate || null,
    endTime: endTime || null,
  });
  const scheduleChanged = () =>
    (startDate || "") !== (wo?.start_date ?? "") ||
    (startTime || "") !== (wo?.start_time ?? "") ||
    (endDate || startDate || "") !== (wo?.end_date ?? "") ||
    (endTime || "") !== (wo?.end_time ?? "");
  const saveActual = useMutation({
    mutationFn: () =>
      updateWorkOrderActualTime({
        data: { workOrderId: wo!.id, patch: schedulePatch() },
      }),
    onSuccess: () => {
      toast.success("Actual time saved");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save the actual time"),
  });
  const save = useMutation({
    mutationFn: () =>
      updateWorkOrder({
        data: {
          workOrderId: wo!.id,
          patch: {
            assigneeEmail: assignee.trim().toLowerCase() || null,
            startDate: startDate || null,
            startTime: startTime || null,
            endDate: endDate || startDate || null,
            endTime: endTime || null,
            notes: notes.trim() || null,
            showPrices,
          },
        },
      }),
    onSuccess: () => {
      toast.success("Work order saved");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });

  if (!sold) return null;
  if (q.isLoading) return null;

  const series = bundle?.series ?? seriesQ.data ?? null;
  const seriesBar = series ? (
    <VisitSeriesBar
      series={series}
      currentId={wo?.id ?? null}
      onSelect={(id) => setSelectedVisitId(id)}
      draft={visitCountDraft}
      setDraft={setVisitCountDraft}
      onSaveCount={() => saveVisits.mutate()}
      savingCount={saveVisits.isPending}
      onCreateNext={() => nextVisit.mutate()}
      creatingNext={nextVisit.isPending}
    />
  ) : null;

  if (!wo) {
    return (
      <section id="work-order" tabIndex={-1} className="scroll-mt-6 space-y-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)] outline-none">
        <h2 className="font-display text-lg font-medium">Work order</h2>
        {seriesBar}
        <p className="text-sm text-muted-foreground">No work order on this sold estimate yet.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="wo-new-assignee">Worker (optional)</Label>
            <WorkerPicker id="wo-new-assignee" value={assignee} onChange={setAssignee} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wo-new-start">Start date</Label>
            <Input id="wo-new-start" type="date" value={startDate} onChange={(e) => {
              const next = e.target.value;
              setStartDate(next);
              if (next && startTime && !endEdited) {
                const plus = plusOneHour(next, startTime);
                setEndDate(plus.date);
                setEndTime(plus.time);
              } else if (!endEdited || !endDate || (endDate && startDate && endDate < next)) setEndDate(next);
            }} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wo-new-start-time">Start time</Label>
            <Input
              id="wo-new-start-time"
              type="time"
              value={startTime}
              onChange={(e) => {
                const next = e.target.value;
                setStartTime(next);
                if (startDate && next && !endEdited) {
                  const plus = plusOneHour(startDate, next);
                  setEndDate(plus.date);
                  setEndTime(plus.time);
                }
              }}
            />
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="wo-new-end">End date</Label>
            <Input
              id="wo-new-end"
              type="date"
              value={endDate}
              min={startDate || undefined}
              onChange={(e) => {
                setEndEdited(true);
                setEndDate(e.target.value);
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="wo-new-end-time">End time</Label>
            <Input
              id="wo-new-end-time"
              type="time"
              value={endTime}
              onChange={(e) => {
                setEndEdited(true);
                setEndTime(e.target.value);
              }}
            />
            <p className="text-xs text-muted-foreground">Filled as 1 hour after the start. Change it to the actual time when the job is done.</p>
          </div>
        </div>
        {!emailOk ? <p className="mt-1 text-xs text-destructive">Enter a valid email address.</p> : null}
        {!datesOk ? <p className="mt-1 text-xs text-destructive">End date can’t be before the start date.</p> : null}
        <Button
          className="mt-3"
          type="button"
          disabled={create.isPending || !emailOk || !datesOk}
          onClick={() => create.mutate()}
        >
          {create.isPending ? "Opening…" : "Create work order"}
        </Button>
      </section>
    );
  }

  const closed = wo.status === "complete" || wo.status === "cancelled";
  const datesLocked = wo.status === "cancelled";
  const reopened = isReopenedWorkOrder(wo);
  const total = bundle!.items.reduce((sum, i) => sum + i.qty * i.unit_price, 0);

  return (
    <section id="work-order" tabIndex={-1} className="scroll-mt-6 space-y-4 rounded-xl bg-card p-4 shadow-[var(--shadow-border)] outline-none">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="font-display text-lg font-medium">
            Work order {workOrderNumberLabel(wo.number)}
          </h2>
          <WorkOrderBadge status={wo.status} />
          {reopened ? <Badge variant="warning">Reopened</Badge> : null}
          {visitLabel(wo.visit_index, series?.visitCount) ? (
            <Badge variant="outline">Visit {visitLabel(wo.visit_index, series?.visitCount)}</Badge>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2">
          {wo.status === "complete" ? (
            <Button type="button" size="sm" variant="outline" disabled={reopen.isPending} onClick={() => reopen.mutate()}>
              {reopen.isPending ? "Reopening…" : "Reopen work order"}
            </Button>
          ) : null}
          {nextWorkOrderStatuses(wo.status).map((s) => (
            <Button
              key={s}
              type="button"
              size="sm"
              variant={s === "cancelled" ? "ghost" : s === "complete" ? "default" : "outline"}
              disabled={move.isPending}
              onClick={() => {
                if (s === "cancelled" && !window.confirm("Cancel this work order? This cannot be undone.")) return;
                move.mutate(s);
              }}
            >
              {ACTION_LABEL[s]}
            </Button>
          ))}
        </div>
      </div>
      {seriesBar}

      <form
        className="grid gap-3 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!datesOk) return;
          if (wo.status === "complete") {
            saveActual.mutate();
            return;
          }
          if (!emailOk) return;
          save.mutate();
        }}
      >
        <div className="space-y-1">
          <Label htmlFor="wo-assignee">Worker</Label>
          <WorkerPicker id="wo-assignee" value={assignee} onChange={setAssignee} disabled={closed} />
          {!emailOk ? <p className="text-xs text-destructive">Enter a valid email address.</p> : (
            <p className="text-xs text-muted-foreground">They get one email with the job details when assigned. Prices are included unless you turn off “Show prices”.</p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-start">Start date</Label>
          <Input
            id="wo-start"
            type="date"
            value={startDate}
            disabled={datesLocked}
            onChange={(e) => {
              const next = e.target.value;
              setStartDate(next);
              if (next && startTime && !endEdited) {
                const plus = plusOneHour(next, startTime);
                setEndDate(plus.date);
                setEndTime(plus.time);
              } else if (!endEdited || !endDate || (endDate && startDate && endDate < next)) setEndDate(next);
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-start-time">Start time</Label>
          <Input
            id="wo-start-time"
            type="time"
            value={startTime}
            disabled={datesLocked}
            onChange={(e) => {
              const next = e.target.value;
              setStartTime(next);
              if (startDate && next && !endEdited) {
                const plus = plusOneHour(startDate, next);
                setEndDate(plus.date);
                setEndTime(plus.time);
              }
            }}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-end">End date</Label>
          <Input
            id="wo-end"
            type="date"
            value={endDate}
            min={startDate || undefined}
            disabled={datesLocked}
            onChange={(e) => {
              setEndEdited(true);
              setEndDate(e.target.value);
            }}
          />
          {!datesOk ? <p className="text-xs text-destructive">End date can’t be before the start date.</p> : null}
        </div>
        <div className="space-y-1">
          <Label htmlFor="wo-end-time">End time</Label>
          <Input
            id="wo-end-time"
            type="time"
            value={endTime}
            disabled={datesLocked}
            onChange={(e) => {
              setEndEdited(true);
              setEndTime(e.target.value);
            }}
          />
          <p className="text-xs text-muted-foreground">Filled as 1 hour after the start. Change it to the actual time when the job is done.</p>
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="wo-notes">Internal notes (shop only)</Label>
          <Textarea
            id="wo-notes"
            value={notes}
            disabled={closed}
            maxLength={4000}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input
            type="checkbox"
            checked={showPrices}
            disabled={closed}
            onChange={(e) => setShowPrices(e.target.checked)}
          />
          Show prices to the worker (line prices and total in their email)
        </label>
        {!closed ? (
          <div className="sm:col-span-2">
            <Button type="submit" size="sm" disabled={save.isPending || !emailOk || !datesOk}>
              {save.isPending ? "Saving…" : "Save work order"}
            </Button>
          </div>
        ) : null}
        {wo.status === "complete" ? (
          <div className="sm:col-span-2 space-y-1">
            <p className="text-xs text-muted-foreground">Change the dates and times to the actual time on site, then save. This is optional.</p>
            <Button
              type="button"
              size="sm"
              disabled={saveActual.isPending || !datesOk}
              onClick={() => saveActual.mutate()}
            >
              {saveActual.isPending ? "Saving…" : "Save actual time"}
            </Button>
          </div>
        ) : null}
      </form>

      {bundle!.jobNimbusEnabled ? (
        <JobNimbusSection workOrderId={wo.id} info={bundle!} onSynced={refresh} />
      ) : null}

      <CustomerNotesPanel
        proposalId={wo.proposal_id}
        notes={bundle!.customerNotes}
        onChanged={refresh}
        hint="Notes the customer left on the estimate. Answer and confirm each one as the job progresses. Open notes do not stop this work order."
      />

      <div>
        <h3 className="text-sm font-semibold">Line items (copied from the accepted estimate)</h3>
        <ul className="mt-2 divide-y divide-border text-sm">
          {bundle!.items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 py-1.5">
              <span>
                {i.name}
                {i.color ? ` · ${i.color}` : ""}
                <span className="text-muted-foreground">
                  {" "}
                  · {i.qty} {i.unit}
                </span>
              </span>
              <span className="tabular-nums">{money(i.qty * i.unit_price)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-1 text-right text-sm font-semibold tabular-nums">{money(total)}</p>
      </div>

      <div>
        <h3 className="text-sm font-semibold">Activity</h3>
        <ol className="mt-2 space-y-1 text-sm text-muted-foreground">
          {bundle!.events.map((ev) => (
            <li key={ev.id}>
              <span className="tabular-nums">{shortDateTime(ev.created_at)}</span> · {ev.actor} ·{" "}
              {ev.kind === "created"
                ? `Opened as ${ev.to_status ? workOrderStatusLabel(ev.to_status) : "work order"}${ev.detail ? ` (${ev.detail})` : ""}`
                : ev.kind === "reopened"
                  ? (ev.detail ?? "Reopened")
                : ev.kind === "status" && ev.from_status && ev.to_status
                  ? `${workOrderStatusLabel(ev.from_status)} → ${workOrderStatusLabel(ev.to_status)}`
                  : ev.detail}
            </li>
          ))}
        </ol>
      </div>
      {wo.status === "complete" ? <InvoicePanel workOrderId={wo.id} workOrderStatus={wo.status} /> : null}
    </section>
  );
}
