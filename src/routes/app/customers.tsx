import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  PropertyTypeFilterBar,
  isCommercial,
  matchesPropertyType,
  propertyTypeCounts,
  type PropertyTypeFilter,
} from "@/components/property-type";
import { HouseCard } from "@/components/site-chrome";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { lastName, shortDate } from "@/lib/housefile/format";
import { listShopIndex } from "@/lib/housefile/server";

export const Route = createFileRoute("/app/customers")({ component: CustomersPage });

function CustomersPage() {
  const q = useQuery({ queryKey: ["shop-index"], queryFn: () => listShopIndex() });
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<PropertyTypeFilter>("all");
  const houses = q.data?.houses ?? [];
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const current = houses.filter((house) => house.job_count > 0 || house.open_proposal_count > 0);
    const list = current.length > 0 ? current : houses;
    if (!needle) return list;
    return list.filter((house) =>
      [
        house.homeowner_name,
        house.address_line,
        house.city,
        house.zip,
        house.homeowner_email,
        house.organization_name,
        isCommercial(house) ? "commercial" : "residential",
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle),
    );
  }, [houses, query]);
  const typeCounts = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const current = houses.filter((house) => house.job_count > 0 || house.open_proposal_count > 0);
    const list = current.length > 0 ? current : houses;
    return propertyTypeCounts(
      needle
        ? list.filter((house) =>
            [house.homeowner_name, house.address_line, house.city, house.zip, house.homeowner_email, house.organization_name]
              .join(" ")
              .toLowerCase()
              .includes(needle),
          )
        : list,
    );
  }, [houses, query]);
  const visible = useMemo(
    () => shown.filter((house) => matchesPropertyType(house, typeFilter)),
    [shown, typeFilter],
  );

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (q.error) return <p className="text-destructive">Could not load customers.</p>;

  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm tracking-wide text-muted-foreground uppercase">Current customers</p>
        <h1 className="font-display text-2xl font-medium tracking-tight md:text-3xl">
          The houses this shop keeps
        </h1>
        <p className="mt-1 max-w-2xl text-muted-foreground">
          Each cover is a house this shop keeps. Open it for the job history, materials,
          measurements, and warranties agreed when the work was sold.
        </p>
      </div>
      <Input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search a customer or address"
        aria-label="Search customers"
      />
      <PropertyTypeFilterBar
        value={typeFilter}
        onChange={setTypeFilter}
        counts={typeCounts}
        noun="customers"
      />
      {visible.length === 0 ? (
        <p className="rounded-xl bg-card px-4 py-8 text-center text-sm text-muted-foreground shadow-[var(--shadow-border)]">
          {houses.length === 0
            ? "No customers yet. A quote opens the first Property Record."
            : typeFilter !== "all" && shown.length > 0
              ? `No ${typeFilter} customers.`
              : "No customers match that search."}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {visible.map((house) => (
            <HouseCard
              key={house.id}
              to="/app/properties/$id"
              params={{ id: house.id }}
              address={house.address_line}
              city={house.city}
              state={house.state}
              zip={house.zip}
              name={house.homeowner_name}
              coverSrc={house.cover_src}
              factCount={house.fact_count}
              jobCount={house.job_count}
              photoCount={house.photo_count}
              openCount={house.open_proposal_count}
              commercial={isCommercial(house)}
              organizationName={house.organization_name}
              footnote={
                <p className="text-sm text-muted-foreground">
                  {house.last_job_title
                    ? `${house.last_job_title}${house.last_job_at ? ` · ${shortDate(house.last_job_at)}` : ""}`
                    : house.open_proposal_count
                      ? "Estimate in progress"
                      : "Open the record"}
                  {lastName(house.homeowner_name) ? ` · ${lastName(house.homeowner_name)}` : ""}
                </p>
              }
            />
          ))}
        </div>
      )}
      {houses.length > shown.length && !query.trim() ? (
        <p className="text-sm text-muted-foreground">
          <Link to="/app/properties" search={{ view: "houses" }} className="underline underline-offset-4">
            All houses on file
          </Link>
        </p>
      ) : null}
    </div>
  );
}
