import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PropertyInvoices } from "@/components/invoice-panel";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  FactsPanel,
  JobTimeline,
  KnownProviders,
  PhotoGrid,
  RecordSection,
} from "@/components/house-panels";
import { WarrantyList } from "@/components/warranty-panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { MaintenanceBadge } from "@/components/status-badge";
import { shortDate } from "@/lib/housefile/format";
import { managerInviteLetter, managerInviteSubject } from "@/lib/housefile/invite";
import { FileSectionNav, MANAGER_SECTIONS } from "@/components/file-section-nav";
import { MaintenanceChecklist, ScheduleTask } from "@/components/maintenance-checklist";
import { RfpForm, RfpList } from "@/components/rfp-panel";
import { CATEGORY_PHOTO } from "@/lib/housefile/fields";
import { heroPhoto } from "@/lib/housefile/map-photo";
import {
  addPortfolioMaintenance,
  completePortfolioMaintenance,
  getPortfolioRecord,
  invitePortfolioOwner,
  removePortfolioMaintenance,
  schedulePortfolioMaintenance,
  updatePortfolioMaintenance,
} from "@/lib/housefile/server";

export const Route = createFileRoute("/manage/$id")({ component: ManageRecord });

function ManageRecord() {
  const { id } = Route.useParams();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ["portfolio-record", id],
    queryFn: () => getPortfolioRecord({ data: id }),
  });
  const refresh = () => {
    void q.refetch();
    void queryClient.invalidateQueries({ queryKey: ["portfolio"] });
  };
  const done = useMutation({
    mutationFn: (taskId: string) => completePortfolioMaintenance({ data: { taskId } }),
    onSuccess: () => {
      toast.success("Logged. Next due date is on the Property Record.");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not log"),
  });
  const schedule = useMutation({
    mutationFn: (input: { taskId: string; scheduledOn: string | null; scheduledNote?: string }) =>
      schedulePortfolioMaintenance({ data: input }),
    onSuccess: () => {
      toast.success("Schedule updated");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not schedule"),
  });
  const addTask = useMutation({
    mutationFn: (input: {
      title: string;
      system: string;
      cadence: string;
      notes?: string;
      alertOn?: boolean;
    }) => addPortfolioMaintenance({ data: { propertyId: id, ...input } }),
    onSuccess: () => {
      toast.success("Added to the schedule.");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not add"),
  });
  const updateTask = useMutation({
    mutationFn: (input: { taskId: string; notes?: string; cadence?: string; alertOn?: boolean }) =>
      updatePortfolioMaintenance({ data: input }),
    onSuccess: () => {
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });
  const removeTask = useMutation({
    mutationFn: (taskId: string) => removePortfolioMaintenance({ data: { taskId } }),
    onSuccess: () => {
      toast.success("Removed from this house.");
      refresh();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not remove"),
  });

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!q.data) return <p className="text-destructive">Property not found.</p>;

  const { house, tasks, claimed, acceptedEstimates } = q.data;
  const p = house.property;
  const open = tasks.filter((t) => !t.completed_at);
  const due = open.filter((t) => new Date(t.due_on) <= new Date(Date.now() + 14 * 86400000));
  const hero = heroPhoto(house.photos);
  const agreed = acceptedEstimates ?? [];

  const sections = agreed.length
    ? MANAGER_SECTIONS
    : MANAGER_SECTIONS.filter((s) => s.id !== "agreed-work");

  return (
    <div className="relative space-y-6 pr-14 sm:pr-16">
      <FileSectionNav sections={sections} />
      {hero && (
        <img
          src={hero.src}
          alt=""
          className="aspect-[16/9] w-full rounded-xl object-cover shadow-[var(--shadow-border)]"
        />
      )}
      <header className="space-y-2">
        <p className="text-sm tracking-wide text-muted-foreground uppercase">Property Record</p>
        <h1 className="font-display text-3xl font-medium tracking-tight">{p.address_line}</h1>
        <p className="text-muted-foreground">
          {p.city}, {p.state} {p.zip}
          {p.homeowner_name ? ` · ${p.homeowner_name}` : ""}
          {claimed
            ? " · Owner claimed"
            : p.homeowner_email
              ? " · Invite sent"
              : " · Not claimed yet"}
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Add photos first. Then house data, the maintenance schedule, and the jobs at this address.
          Shops quote in their own shop.
        </p>
      </header>

      <RecordSection
        id="invite-owner"
        title="Invite the owner"
        blurb={
          claimed
            ? "The owner has a login on this record. You still keep the file in the portfolio."
            : "They claim the same Property Record. You keep managing the house."
        }
        photo={CATEGORY_PHOTO.house}
        countLabel={claimed ? "Claimed" : p.homeowner_email ? "Invite sent" : "Not claimed"}
        chips={
          p.homeowner_email ? (
            <ul className="flex flex-wrap gap-1.5">
              <li className="inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                {p.homeowner_name && p.homeowner_name !== "Owner" ? p.homeowner_name : p.homeowner_email}
              </li>
            </ul>
          ) : undefined
        }
      >
        <InviteOwner
          propertyId={p.id}
          claimed={claimed}
          currentEmail={p.homeowner_email}
          currentName={p.homeowner_name}
          inviteToken={p.invite_token}
          address={`${p.address_line}, ${p.city}, ${p.state} ${p.zip}`}
          office={q.data.portfolioName}
          onDone={() => q.refetch()}
        />
      </RecordSection>
      <div id="photos" className="scroll-mt-20">
        <PhotoGrid file={house} mode="homeowner" token={p.share_token} onChanged={() => q.refetch()} />
      </div>
      <div id="house-data" className="scroll-mt-20">
        <FactsPanel file={house} mode="homeowner" token={p.share_token} onChanged={() => q.refetch()} />
      </div>
      <RecordSection
        id="maintenance"
        title="Maintenance Schedule"
        blurb={`${due.length} due in the next two weeks. Marked-done work files into a month folder for the service record.`}
        photo={CATEGORY_PHOTO.systems}
        countLabel={`${open.length} open`}
        chips={
          due.length ? (
            <ul className="flex flex-wrap gap-1.5">
              {due.slice(0, 6).map((t) => (
                <li key={t.id} className="inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
                  {t.title}
                </li>
              ))}
            </ul>
          ) : undefined
        }
      >
        <MaintenanceChecklist
          tasks={open}
          completedTasks={tasks.filter((t) => t.completed_at)}
          clientSince={p.created_at}
          donePending={done.isPending}
          removePending={removeTask.isPending}
          addPending={addTask.isPending}
          updatePending={updateTask.isPending}
          extra={(t) => (
            <ScheduleTask
              task={t}
              pending={schedule.isPending}
              onSave={(scheduledOn, scheduledNote) =>
                schedule.mutate({ taskId: t.id, scheduledOn, scheduledNote })
              }
            />
          )}
          onDone={(taskId) => done.mutate(taskId)}
          onRemove={(taskId) => removeTask.mutate(taskId)}
          onAdd={(input) => addTask.mutate(input)}
          onUpdate={(input) => updateTask.mutate(input)}
        />
      </RecordSection>
      <div id="jobs" className="scroll-mt-20">
        <JobTimeline file={house} />
      </div>
      <PropertyInvoices propertyId={p.id} viewer="pm" />
      <div id="shops" className="scroll-mt-20">
        <KnownProviders providers={q.data.knownProviders ?? []} />
      </div>
      <div id="warranties" className="scroll-mt-20">
        <WarrantyList
          file={house}
          mode="homeowner"
          token={p.share_token}
          onChanged={() => q.refetch()}
        />
      </div>
      <RecordSection
        id="request-estimates"
        title="Request Estimates"
        blurb="Measure first. Known shop from Estimates in the navbar, or request bids from shops that service this address."
        photo={CATEGORY_PHOTO.paint}
        chips={
          <ul className="flex flex-wrap gap-1.5">
            <li className="inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
              Invite a shop
            </li>
            <li className="inline-flex rounded-full bg-muted px-2.5 py-1 text-xs font-semibold">
              How to measure
            </li>
          </ul>
        }
      >
        <p className="text-sm text-muted-foreground">
          Invite a go-to shop and take measurements on{" "}
          <Link to="/manage/estimates" className="underline underline-offset-2">
            Estimates
          </Link>
          .
        </p>
        <RfpList houseToken={p.share_token} />
        <RfpForm
          houseToken={p.share_token}
          addressLine={p.address_line}
          city={p.city}
          state={p.state}
          zip={p.zip}
          homeownerName={p.homeowner_name}
        />
      </RecordSection>

      {agreed.length > 0 ? (
        <RecordSection
          id="agreed-work"
          title="Agreed work"
          blurb="Estimates the owner has already accepted. They count as scheduled until the shop logs the job complete."
          photo={CATEGORY_PHOTO.house}
          countLabel={`${agreed.length} on file`}
        >
          <ul className="divide-y divide-border rounded-md bg-background shadow-[var(--shadow-border)]">
            {agreed.map((pr) => (
              <li key={pr.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <div>
                  <p className="font-medium">{pr.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {pr.company_name} · accepted {shortDate(pr.accepted_at)}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <MaintenanceBadge status="scheduled" />
                  {pr.share_token ? (
                    <Button asChild size="sm" variant="outline">
                      <Link to="/p/$token" params={{ token: pr.share_token }}>
                        View estimate
                      </Link>
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </RecordSection>
      ) : null}
    </div>
  );
}

function InviteOwner({
  propertyId,
  claimed,
  currentEmail,
  currentName,
  inviteToken,
  address,
  office,
  onDone,
}: {
  propertyId: string;
  claimed: boolean;
  currentEmail: string;
  currentName: string;
  inviteToken: string;
  address: string;
  office: string;
  onDone: () => void;
}) {
  const [email, setEmail] = useState(currentEmail);
  const [name, setName] = useState(currentName === "Owner" ? "" : currentName);

  useEffect(() => {
    setEmail(currentEmail);
    setName(currentName === "Owner" ? "" : currentName);
  }, [currentEmail, currentName]);
  const invite = useMutation({
    mutationFn: () =>
      invitePortfolioOwner({
        data: { propertyId, email, name: name.trim() || undefined },
      }),
    onSuccess: (res) => {
      toast.success(res.emailed ? "Invitation sent" : "Invite link ready");
      onDone();
      const path = `/invite/${res.inviteToken}`;
      void navigator.clipboard?.writeText(`${window.location.origin}${path}`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not invite"),
  });

  const inviteUrl = `${typeof window !== "undefined" ? window.location.origin : ""}/invite/${inviteToken}`;
  const letter = managerInviteLetter({
    name: name.trim() || currentName || "there",
    address,
    office,
    inviteUrl: inviteUrl || `/invite/${inviteToken}`,
  });
  const subject = managerInviteSubject(office, address);

  return (
    <div className="space-y-4">
      {claimed ? (
        <p className="text-sm text-muted-foreground">
          Claimed
          {currentEmail ? ` · ${currentEmail}` : ""}
          {currentName && currentName !== "Owner" ? ` · ${currentName}` : ""}.
        </p>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            invite.mutate();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="owner-email">Owner email</Label>
            <Input
              id="owner-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="owner-name">Owner name (optional)</Label>
            <Input id="owner-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={invite.isPending}>
              {invite.isPending ? "Sending…" : "Send invitation"}
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                window.location.href = `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(letter)}`;
              }}
            >
              Open in email
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(`${window.location.origin}/invite/${inviteToken}`).then(
                  () => toast.success("Invite link copied"),
                  () => toast.error("Could not copy the link"),
                );
              }}
            >
              Copy invite link
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
