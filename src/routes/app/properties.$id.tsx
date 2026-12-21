import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import {
  Completeness,
  FactsPanel,
  JobTimeline,
  MissingChips,
  PhotoGrid,
} from "@/components/house-panels";
import { WarrantyList } from "@/components/warranty-panel";
import { FileSectionNav, CONTRACTOR_SECTIONS } from "@/components/file-section-nav";
import { PropertyTypeEditor } from "@/components/property-type";
import { QuoteTypePicker } from "@/components/quote-type";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getContractorProperty, updatePropertyType } from "@/lib/housefile/server";

export const Route = createFileRoute("/app/properties/$id")({ component: PropertyPage });

function PropertyPage() {
  const { id } = Route.useParams();
  const navigate = useNavigate();
  const q = useQuery({
    queryKey: ["property", id],
    queryFn: () => getContractorProperty({ data: id }),
  });
  const queryClient = useQueryClient();
  const saveType = useMutation({
    mutationFn: (next: { propertyType: "residential" | "commercial"; organizationName: string | null }) =>
      updatePropertyType({ data: { propertyId: id, ...next } }),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["property", id] }),
        queryClient.invalidateQueries({ queryKey: ["shop-index"] }),
      ]);
    },
  });
  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!q.data) return <p className="text-destructive">House not found.</p>;
  const file = q.data;
  const p = file.property;

  const sections = file.proposals.length
    ? CONTRACTOR_SECTIONS
    : CONTRACTOR_SECTIONS.filter((s) => s.id !== "quotes");

  return (
    <div className="relative space-y-6 pr-14 sm:pr-16">
      <FileSectionNav sections={sections} />
      <header className="space-y-2">
        <p className="text-sm text-muted-foreground">
          <Link to="/app/customers" className="underline-offset-4 hover:underline">
            Customers
          </Link>
          {" · "}
          {file.company.name}
        </p>
        <h1 className="font-display text-3xl font-medium tracking-tight md:text-4xl">
          {p.address_line}
        </h1>
        <p className="text-muted-foreground">
          {p.city}, {p.state} {p.zip}
        </p>
        <p className="text-muted-foreground">
          Client {p.homeowner_name}
          {p.homeowner_email ? ` · ${p.homeowner_email}` : ""}
          {p.homeowner_phone ? ` · ${p.homeowner_phone}` : ""}
        </p>
        <PropertyTypeEditor
          propertyType={p.property_type}
          organizationName={p.organization_name}
          onSave={(next) => saveType.mutateAsync(next)}
        />
        <div className="rounded-xl bg-card p-3 shadow-[var(--shadow-border)]">
          <QuoteTypePicker
            onPick={(workId) => {
              void navigate({ to: "/app/new", search: { property: p.id, work: workId } });
            }}
            hint="This Property Record is a start, not the whole house. Pick the trade you are quoting — a painter’s record will not price a roof."
          />
        </div>
        <Completeness filled={file.filledCount} total={file.totalCount} />
        <MissingChips file={file} limit={8} href="#house-data" />
        <div className="flex flex-wrap gap-2">
          <Button asChild>
            <Link to="/app/new" search={{ property: p.id }}>
              Start a Quote for this house
            </Link>
          </Button>
        </div>
      </header>

      {file.proposals.length > 0 && (
        <section id="quotes" className="scroll-mt-20 space-y-3">
          <h2 className="font-display text-xl font-medium">Quotes at this house</h2>
          <ul className="divide-y divide-border rounded-xl bg-card shadow-[var(--shadow-border)]">
            {file.proposals.map((pr) => (
              <li key={pr.id}>
                <Link
                  to="/app/proposals/$id"
                  params={{ id: pr.id }}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <span>{pr.title}</span>
                  <StatusBadge status={pr.status} />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div id="photos" className="scroll-mt-20">
        <PhotoGrid file={file} mode="contractor" onChanged={() => q.refetch()} />
      </div>
      <div id="jobs" className="scroll-mt-20">
        <JobTimeline file={file} defaultOpen />
      </div>
      <div id="materials" className="scroll-mt-20">
        <JobTimeline file={file} mode="materials" defaultOpen />
      </div>
      <div id="warranties" className="scroll-mt-20">
        <WarrantyList
          file={file}
          defaultOpen
          mode="contractor"
          onChanged={() => q.refetch()}
        />
      </div>
      <div id="house-data" className="scroll-mt-20">
        <FactsPanel file={file} mode="contractor" onChanged={() => q.refetch()} />
      </div>
    </div>
  );
}
