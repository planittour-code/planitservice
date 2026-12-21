import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { ProposalDoc } from "@/components/proposal-doc";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkOrderPanel } from "@/components/work-order-panel";
import {
  acceptProposalVerbal,
  approveProposal,
  createWorkOrder,
  deleteProposal,
  duplicateProposal,
  getContractorProposal,
  getWorkOrderForProposal,
  listTeam,
} from "@/lib/housefile/server";

export const Route = createFileRoute("/app/proposals/$id")({ component: ProposalPage });

function ProposalPage() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["proposal", id],
    queryFn: () => getContractorProposal({ data: id }),
  });
  const team = useQuery({ queryKey: ["team"], queryFn: () => listTeam() });
  const approve = useMutation({
    mutationFn: () => approveProposal({ data: id }),
    onSuccess: (result) => {
      toast.success(
        result.emailed
          ? "Estimate emailed to the homeowner and the office on this File"
          : "Approved. Email did not go out.",
      );
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not approve"),
  });
  const remove = useMutation({
    mutationFn: () => deleteProposal({ data: id }),
    onSuccess: (result) => {
      toast.success("Estimate deleted");
      void navigate({ to: "/app/properties/$id", params: { id: result.propertyId } });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not delete"),
  });
  const duplicate = useMutation({
    mutationFn: () => duplicateProposal({ data: id }),
    onSuccess: (result) => {
      toast.success("Copied to a new draft");
      void navigate({ to: "/app/proposals/$id", params: { id: result.id } });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not duplicate"),
  });
  const openWorkOrder = useMutation({
    mutationFn: async () => {
      const existing = await getWorkOrderForProposal({ data: id });
      if (!existing?.workOrder) await createWorkOrder({ data: { proposalId: id } });
    },
    onSuccess: async () => {
      await q.refetch();
      // The panel renders after the refetch; wait a tick for it to mount.
      window.setTimeout(() => {
        const el = document.getElementById("work-order");
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        const picker = el.querySelector<HTMLElement>("select, input");
        (picker ?? el).focus({ preventScroll: true });
      }, 150);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not open work order"),
  });
  const [verbalOpen, setVerbalOpen] = useState(false);
  const [verbalNote, setVerbalNote] = useState("");
  const verbal = useMutation({
    mutationFn: () => acceptProposalVerbal({ data: { proposalId: id, note: verbalNote.trim() || null } }),
    onSuccess: async (result) => {
      setVerbalOpen(false);
      toast.success(
        result.already
          ? "This estimate was already accepted. Work order is ready."
          : result.emailed
            ? "Verbal confirmation recorded. Estimate accepted, work order created, confirmation emailed to the homeowner."
            : "Verbal confirmation recorded. Estimate accepted and work order created.",
      );
      await Promise.all([
        q.refetch(),
        queryClient.invalidateQueries({ queryKey: ["work-order", id] }),
      ]);
      // Give the work order panel time to render, then jump to the Worker dropdown.
      window.setTimeout(() => {
        const el = document.getElementById("work-order");
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "start" });
        const picker = el.querySelector<HTMLElement>("select");
        (picker ?? el).focus({ preventScroll: true });
      }, 300);
    },
    onError: (err) =>
      toast.error(err instanceof Error ? err.message : "Could not record the verbal confirmation"),
  });
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!q.data) return <p className="text-destructive">Proposal not found.</p>;
  const bundle = q.data;
  const owner = team.data?.role === "owner";

  return (
    <div className="space-y-6">
      {bundle.proposal.status === "pending" && (
        <div className="rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
          <p className="font-medium">Waiting on the owner</p>
          <p className="text-sm text-muted-foreground">
            A cost was not in materials. The shop Owner is emailed automatically. Approve to send
            this to the homeowner and write the cost into materials.
          </p>
          {owner && (
            <Button
              className="mt-3"
              type="button"
              disabled={approve.isPending}
              onClick={() => approve.mutate()}
            >
              {approve.isPending ? "Sending…" : "Approve and Send Estimate"}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {(() => {
          const sold =
            bundle.proposal.status === "accepted" || bundle.proposal.status === "completed";
          return (
            <span
              className="inline-flex"
              title={sold ? "Assign this job to a worker" : "Available once the customer accepts this estimate"}
            >
              <Button
                type="button"
                size="sm"
                variant={sold ? "default" : "outline"}
                disabled={!sold || openWorkOrder.isPending}
                onClick={() => openWorkOrder.mutate()}
              >
                {openWorkOrder.isPending ? "Opening…" : "Assign Work Order"}
              </Button>
            </span>
          );
        })()}
        {(() => {
          const st = bundle.proposal.status;
          const canVerbal = st !== "accepted" && st !== "completed" && st !== "pending";
          return canVerbal ? (
            <Button
              type="button"
              size="sm"
              variant="default"
              aria-expanded={verbalOpen}
              onClick={() => {
                if (!verbalNote) {
                  const name = bundle.property.homeowner_name?.trim();
                  setVerbalNote(name ? `${name} — verbal confirmation by phone` : "Verbal confirmation by phone");
                }
                setVerbalOpen((v) => !v);
              }}
            >
              Accept by phone
            </Button>
          ) : null;
        })()}
        <Button asChild variant="ghost" size="sm">
          <Link to="/app/properties/$id" params={{ id: bundle.property.id }}>
            Property Record
          </Link>
        </Button>
        {bundle.proposal.status !== "pending" ? (
          <Button asChild variant="outline" size="sm">
            <a href={`/p/${bundle.proposal.share_token}`} target="_blank" rel="noreferrer">
              Customer estimate
            </a>
          </Button>
        ) : null}
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={duplicate.isPending}
          onClick={() => duplicate.mutate()}
        >
          {duplicate.isPending ? "Copying…" : "Duplicate as new draft"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={remove.isPending}
          onClick={() => {
            if (
              window.confirm(
                "Delete this estimate? Jobs already on the Property Record stay.",
              )
            ) {
              remove.mutate();
            }
          }}
        >
          {remove.isPending ? "Deleting…" : "Delete estimate"}
        </Button>
      </div>
      {verbalOpen &&
      bundle.proposal.status !== "accepted" &&
      bundle.proposal.status !== "completed" &&
      bundle.proposal.status !== "pending" ? (
        <form
          className="space-y-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]"
          onSubmit={(e) => {
            e.preventDefault();
            if (!verbal.isPending) verbal.mutate();
          }}
        >
          <div>
            <p className="font-medium">Accept by phone (verbal confirmation)</p>
            <p className="text-sm text-muted-foreground">
              Records that the client accepted this estimate verbally, marks it accepted, creates the
              work order, and logs who recorded it.
            </p>
          </div>
          <div className="space-y-1">
            <label htmlFor="verbal-note" className="text-sm font-medium">
              Who confirmed / phone note (optional)
            </label>
            <Input
              id="verbal-note"
              value={verbalNote}
              maxLength={500}
              placeholder="Homeowner name — verbal confirmation by phone"
              onChange={(e) => setVerbalNote(e.target.value)}
            />
          </div>
          {verbal.isError ? (
            <p role="alert" className="text-sm font-medium text-destructive">
              {verbal.error instanceof Error && verbal.error.message
                ? verbal.error.message
                : "Could not record the verbal confirmation. Please try again."}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" disabled={verbal.isPending}>
              {verbal.isPending ? "Accepting…" : "Confirm & Create Work Order"}
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setVerbalOpen(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      <WorkOrderPanel
        proposalId={bundle.proposal.id}
        proposalStatus={bundle.proposal.status}
        onChanged={() => q.refetch()}
      />
      <ProposalDoc
        bundle={bundle}
        mode="contractor"
        shopRole={team.data?.role === "owner" ? "owner" : "sales"}
        onChanged={() => q.refetch()}
      />
    </div>
  );
}

