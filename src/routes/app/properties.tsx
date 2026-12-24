import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, Outlet, useNavigate, useParams } from "@tanstack/react-router";
import { Folder } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { z } from "zod";
import {
  CommercialBadge,
  PropertyTypeFilterBar,
  isCommercial,
  matchesPropertyType,
  propertyTypeCounts,
  type PropertyTypeFilter,
} from "@/components/property-type";
import { HouseCard } from "@/components/site-chrome";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { shortDate } from "@/lib/housefile/format";
import { reopenedJobStaysInOpenJobs } from "@/lib/housefile/work-orders";
import { listShopIndex } from "@/lib/housefile/server";
import type { PropertyListRow, ShopClientRow, ShopWorkRow } from "@/lib/housefile/types";
import { cn } from "@/lib/utils";

const queryString = z.preprocess(
  (v) => (v == null || v === "" ? undefined : String(v)),
  z.string().optional(),
);

const searchSchema = z.object({
  view: z.preprocess((v) => {
    const value = String(v ?? "");
    return value === "clients" || value === "houses" || value === "jobs" ? value : undefined;
  }, z.enum(["jobs", "clients", "houses"]).optional()),
  q: queryString,
});

type ShopView = "jobs" | "clients" | "houses";

export const Route = createFileRoute("/app/properties")({
  validateSearch: (s) => searchSchema.parse(s),
  component: PropertiesLayout,
});

function PropertiesLayout() {
  const { id } = useParams({ strict: false }) as { id?: string };
  if (id) return <Outlet />;
  return <PropertiesPage />;
}

function PropertiesPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ["shop-index"], queryFn: () => listShopIndex() });
  const view: ShopView = search.view ?? "jobs";
  const query = search.q ?? "";

  const houses = q.data?.houses ?? [];
  const work = q.data?.work ?? [];
  const clients = q.data?.clients ?? [];

  const [typeFilter, setTypeFilter] = useState<PropertyTypeFilter>("all");
  const searchedWork = useMemo(() => work.filter((row) => matchesHay(hayForWork(row), query)), [work, query]);
  const searchedClients = useMemo(
    () => clients.filter((row) => matchesHay(hayForClient(row), query)),
    [clients, query],
  );
  const searchedHouses = useMemo(
    () => houses.filter((row) => matchesHay(hayForHouse(row), query)),
    [houses, query],
  );
  const filteredWork = useMemo(
    () => searchedWork.filter((row) => matchesPropertyType(row, typeFilter)),
    [searchedWork, typeFilter],
  );
  const filteredClients = useMemo(
    () =>
      searchedClients.filter((row) =>
        typeFilter === "all" ? true : typeFilter === "commercial" ? Boolean(row.commercial) : !row.commercial,
      ),
    [searchedClients, typeFilter],
  );
  const filteredHouses = useMemo(
    () => searchedHouses.filter((row) => matchesPropertyType(row, typeFilter)),
    [searchedHouses, typeFilter],
  );
  const typeCounts =
    view === "jobs"
      ? propertyTypeCounts(searchedWork)
      : view === "clients"
        ? propertyTypeCounts(searchedClients.map((c) => ({ property_type: c.commercial ? "commercial" : "residential" })))
        : propertyTypeCounts(searchedHouses);

  function setView(next: ShopView) {
    void navigate({
      to: "/app/properties",
      search: { view: next === "jobs" ? undefined : next, q: query.trim() || undefined },
    });
  }

  function setQuery(next: string) {
    void navigate({
      to: "/app/properties",
      search: { view: view === "jobs" ? undefined : view, q: next.trim() ? next : undefined },
      replace: true,
    });
  }

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error) {
    return <p className="text-destructive">{q.error instanceof Error ? q.error.message : "Could not load jobs."}</p>;
  }

  const emptyShop = houses.length === 0 && work.length === 0 && filteredWork.length === 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-medium tracking-tight">Jobs</h1>
          <p className="mt-1 text-muted-foreground">
            Open jobs stay current. When a month closes, completed work files into a folder for that month.
          </p>
        </div>
        <Button asChild>
          <Link to="/app/new">Start a Quote</Link>
        </Button>
      </div>

      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search address, client, email, or job title"
        aria-label="Search jobs, clients, and houses"
      />

      <PropertyTypeFilterBar
        value={typeFilter}
        onChange={setTypeFilter}
        counts={typeCounts}
        noun={view === "jobs" ? "jobs" : view === "clients" ? "clients" : "houses"}
      />

      <div className="flex flex-wrap gap-2">
        <ViewTab
          label="Jobs"
          count={filteredWork.length}
          active={view === "jobs"}
          onClick={() => setView("jobs")}
        />
        <ViewTab
          label="Clients"
          count={filteredClients.length}
          active={view === "clients"}
          onClick={() => setView("clients")}
        />
        <ViewTab
          label="Houses"
          count={filteredHouses.length}
          active={view === "houses"}
          onClick={() => setView("houses")}
        />
      </div>

      {emptyShop ? (
        <p className="rounded-xl bg-card px-4 py-8 text-center text-sm text-muted-foreground shadow-[var(--shadow-border)]">
          No houses yet. Send a quote and the address, the client, and the job land here.
        </p>
      ) : view === "jobs" ? (
        <JobsList rows={filteredWork} query={query} typeFilter={typeFilter} />
      ) : view === "clients" ? (
        <ClientsList rows={filteredClients} query={query} typeFilter={typeFilter} />
      ) : (
        <HousesList rows={filteredHouses} query={query} typeFilter={typeFilter} />
      )}
    </div>
  );
}

function ViewTab({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs",
        active ? "bg-primary text-primary-foreground" : "bg-card text-muted-foreground shadow-[var(--shadow-border)]",
      )}
    >
      {label}
      <span className={cn("tabular-nums", active ? "text-primary-foreground/80" : "text-muted-foreground")}>
        {count}
      </span>
    </button>
  );
}

function JobsList({
  rows,
  query,
  typeFilter,
}: {
  rows: ShopWorkRow[];
  query: string;
  typeFilter: PropertyTypeFilter;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {typeFilter !== "all" && !query.trim()
          ? `No ${typeFilter} jobs.`
          : query.trim()
            ? "No jobs match that search."
            : "No leads, open estimates, or completed jobs yet."}
      </p>
    );
  }
  const incoming = sortWorkByDate(rows.filter((row) => row.kind === "invite"));
  const live = sortWorkByDate(
    rows.filter((row) => row.kind === "proposal" && row.status !== "draft" && row.status !== "pending"),
  );
  const drafts = sortWorkByDate(
    rows.filter((row) => row.kind === "proposal" && (row.status === "draft" || row.status === "pending")),
  );
  const done = rows.filter((row) => row.kind === "job");
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  const currentDone = sortWorkByDate(done.filter((row) => monthKey(workTime(row)) === currentMonth));
  // Reopened work orders (warranty / go-back) stay in Open jobs even after their month is filed.
  const reopenedFromFiled = sortWorkByDate(
    done.filter(
      (row) =>
        monthKey(workTime(row)) !== currentMonth &&
        monthKey(workTime(row)) !== "unknown" &&
        reopenedJobStaysInOpenJobs(row),
    ),
  );
  const filed = done.filter(
    (row) =>
      monthKey(workTime(row)) !== currentMonth &&
      monthKey(workTime(row)) !== "unknown" &&
      !reopenedJobStaysInOpenJobs(row),
  );
  const undated = sortWorkByDate(done.filter((row) => monthKey(workTime(row)) === "unknown"));
  const open = [...live, ...currentDone, ...undated];
  // Reopened jobs from a filed month lead Open jobs.
  const openWithReopened = [...reopenedFromFiled, ...open];
  const months = groupJobsByMonth(filed);
  return (
    <div className="space-y-4">
      {incoming.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Leads</h2>
          <WorkRows rows={incoming} />
        </section>
      )}
      {drafts.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Draft</h2>
          <p className="text-sm text-muted-foreground">
            Saved estimates you can reopen and finish before sending.
          </p>
          <WorkRows rows={drafts} />
        </section>
      )}
      <section className="space-y-2">
        <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Open jobs</h2>
        {openWithReopened.length > 0 ? (
          <WorkRows rows={openWithReopened} />
        ) : (
          <p className="text-sm text-muted-foreground">No current jobs. Sent estimates and sold work stay here until the month files them.</p>
        )}
      </section>
      {months.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-xs tracking-wide text-muted-foreground uppercase">Filed by month</h2>
          <ul className="space-y-4">
            {months.map((month) => (
              <li key={month.key}>
                <MonthFolder label={month.label} count={month.rows.length}>
                  <WorkRows rows={month.rows} />
                </MonthFolder>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function MonthFolder({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <details className="group/folder">
      <summary className="relative cursor-pointer list-none pt-6 [&::-webkit-details-marker]:hidden">
        <span
          aria-hidden
          className="absolute top-0 left-3 h-6 w-36 rounded-t-md bg-chip-gutters shadow-[var(--shadow-border)]"
        />
        <span className="relative flex min-h-12 items-center justify-between gap-3 rounded-xl bg-chip-gutters px-4 py-3 text-foreground shadow-[var(--shadow-border)] transition-[box-shadow] duration-150 group-open/folder:rounded-b-none group-open/folder:shadow-[var(--shadow-border-hover)]">
          <span className="flex min-w-0 items-center gap-2">
            <Folder className="size-5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate font-display text-lg font-medium">{label}</span>
          </span>
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
            {count} {count === 1 ? "job" : "jobs"}
          </span>
        </span>
      </summary>
      <div className="rounded-b-xl bg-paper px-1.5 pt-2 pb-1.5 shadow-[var(--shadow-border)]">
        {children}
      </div>
    </details>
  );
}

function toTime(value: string | Date | null | undefined) {
  if (!value) return 0;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  const raw = String(value);
  const d = new Date(raw.length <= 10 ? `${raw}T12:00:00` : raw);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function workTime(row: ShopWorkRow) {
  return toTime(row.completed_at) || toTime(row.created_at);
}

function sortWorkByDate(rows: ShopWorkRow[]) {
  return [...rows].sort((a, b) => workTime(b) - workTime(a));
}

function groupJobsByMonth(rows: ShopWorkRow[]) {
  const map = new Map<string, ShopWorkRow[]>();
  for (const row of rows) {
    const key = monthKey(workTime(row));
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  return [...map.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([key, monthRows]) => ({
      key,
      label: monthLabel(key),
      rows: sortWorkByDate(monthRows),
    }));
}

function monthKey(time: number) {
  if (!time) return "unknown";
  const d = new Date(time);
  if (Number.isNaN(d.getTime())) return "unknown";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabel(key: string) {
  if (key === "unknown") return "Undated";
  const [year, month] = key.split("-").map(Number);
  if (!year || !month) return "Undated";
  const d = new Date(year, month - 1, 1);
  if (Number.isNaN(d.getTime())) return "Undated";
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(d);
}

function WorkRows({ rows }: { rows: ShopWorkRow[] }) {
  return (
    <ul className="divide-y divide-border rounded-xl bg-card shadow-[var(--shadow-border)]">
      {rows.map((row) => {
        const body = (
          <>
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                {row.title}
                {isCommercial(row) ? <CommercialBadge organizationName={row.organization_name} /> : null}
              </p>
              <p className="text-sm text-muted-foreground">
                {row.homeowner_name} · {row.address_line}
                {row.city ? `, ${row.city}` : ""}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={row.status} />
              <span className="text-sm text-muted-foreground">
                {shortDate(row.completed_at || row.created_at)}
              </span>
            </div>
          </>
        );
        const className =
          "flex min-h-14 flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between";
        return (
          <li key={`${row.kind}-${row.id}`}>
            {row.kind === "invite" && row.invite_token ? (
              <Link to="/app/new" search={{ invite: row.invite_token }} className={className}>
                {body}
              </Link>
            ) : row.kind === "proposal" || row.proposal_id ? (
              <Link to="/app/proposals/$id" params={{ id: row.proposal_id || row.id }} className={className}>
                {body}
              </Link>
            ) : (
              <Link to="/app/properties/$id" params={{ id: row.property_id }} className={className}>
                {body}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ClientsList({
  rows,
  query,
  typeFilter,
}: {
  rows: ShopClientRow[];
  query: string;
  typeFilter: PropertyTypeFilter;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {typeFilter !== "all" && !query.trim()
          ? `No ${typeFilter} clients.`
          : query.trim()
            ? "No clients match that search."
            : "Clients appear when a house has a name and email."}
      </p>
    );
  }
  return (
    <ul className="space-y-3">
      {rows.map((client) => (
        <li key={client.key} className="rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
          <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between">
            <div>
              <p className="flex flex-wrap items-center gap-2 font-display text-lg font-medium">
                {client.name}
                {client.commercial ? <CommercialBadge organizationName={client.organization_name} /> : null}
              </p>
              <p className="text-sm text-muted-foreground">
                {client.email || "No email"}
                {client.phone ? ` · ${client.phone}` : ""}
              </p>
            </div>
            <p className="text-sm text-muted-foreground">
              {client.houseCount} {client.houseCount === 1 ? "house" : "houses"}
              {client.openCount ? ` · ${client.openCount} open` : ""}
              {client.jobCount ? ` · ${client.jobCount} completed` : ""}
            </p>
          </div>
          <ul className="mt-3 divide-y divide-border rounded-lg bg-background">
            {client.houses.map((house) => (
              <li key={house.id}>
                <Link
                  to="/app/properties/$id"
                  params={{ id: house.id }}
                  className="flex h-7 items-center justify-between gap-3 px-3 text-xs"
                >
                  <span>{house.address_line}</span>
                  <span className="text-muted-foreground">
                    {house.city}, {house.state} {house.zip}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

function HousesList({
  rows,
  query,
  typeFilter,
}: {
  rows: PropertyListRow[];
  query: string;
  typeFilter: PropertyTypeFilter;
}) {
  if (rows.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        {typeFilter !== "all" && !query.trim()
          ? `No ${typeFilter} houses.`
          : query.trim()
            ? "No houses match that search."
            : "No houses on file."}
      </p>
    );
  }
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {rows.map((p) => (
        <HouseCard
          key={p.id}
          to="/app/properties/$id"
          params={{ id: p.id }}
          address={p.address_line}
          city={p.city}
          state={p.state}
          zip={p.zip}
          name={p.homeowner_name}
          coverSrc={p.cover_src}
          factCount={p.fact_count}
          jobCount={p.job_count}
          photoCount={p.photo_count}
          openCount={p.open_proposal_count}
          commercial={isCommercial(p)}
          organizationName={p.organization_name}
        />
      ))}
    </div>
  );
}

function matchesHay(hay: string, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return hay.includes(q);
}

function hayForWork(row: ShopWorkRow) {
  return [
    row.title,
    row.summary,
    row.homeowner_name,
    row.homeowner_email,
    row.homeowner_phone,
    row.address_line,
    row.city,
    row.state,
    row.zip,
    row.status,
    row.organization_name,
    isCommercial(row) ? "commercial" : "residential",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function hayForClient(row: ShopClientRow) {
  return [
    row.name,
    row.email,
    row.phone,
    ...row.houses.flatMap((h) => [h.address_line, h.city, h.state, h.zip, h.organization_name]),
    row.commercial ? "commercial" : "residential",
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function hayForHouse(row: PropertyListRow) {
  return [row.address_line, row.city, row.state, row.zip, row.homeowner_name, row.homeowner_email, row.homeowner_phone, row.organization_name, isCommercial(row) ? "commercial" : "residential"]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}
