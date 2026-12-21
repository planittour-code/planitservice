import { Building2, Home } from "lucide-react";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export type PropertyType = "residential" | "commercial";

export function normalizePropertyType(value: unknown): PropertyType {
  return value === "commercial" ? "commercial" : "residential";
}

export function isCommercial(row: { property_type?: string | null } | null | undefined) {
  return row?.property_type === "commercial";
}

/** Residential | Commercial, one click. */
export function PropertyTypeToggle({
  value,
  onChange,
  disabled,
  label = "Property type",
  id,
}: {
  value: PropertyType;
  onChange: (next: PropertyType) => void;
  disabled?: boolean;
  label?: string;
  id?: string;
}) {
  const options: { id: PropertyType; label: string; Icon: typeof Home }[] = [
    { id: "residential", label: "Residential", Icon: Home },
    { id: "commercial", label: "Commercial", Icon: Building2 },
  ];
  return (
    <div className="space-y-1" id={id}>
      <p className="text-sm font-medium">{label}</p>
      <div
        role="radiogroup"
        aria-label={label}
        className="inline-flex rounded-md bg-muted p-0.5 shadow-[var(--shadow-border)]"
      >
        {options.map((opt) => {
          const on = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                if (!on) onChange(opt.id);
              }}
              className={cn(
                "inline-flex min-h-9 items-center gap-1.5 rounded px-3 text-sm disabled:opacity-60",
                on ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <opt.Icon className="size-4 shrink-0" aria-hidden />
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Optional Company / Property Name, shown when Commercial is selected. */
export function OrganizationNameField({
  id,
  value,
  onChange,
  disabled,
}: {
  id: string;
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Company / Property Name (optional)</Label>
      <Input
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Atlanta Country Club"
        autoComplete="organization"
        maxLength={160}
      />
    </div>
  );
}

export function CommercialBadge({
  organizationName,
  className,
}: {
  organizationName?: string | null;
  className?: string;
}) {
  const org = organizationName?.trim();
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full bg-secondary/10 px-2 py-0.5 text-xs font-medium text-secondary",
        className,
      )}
      title={org ? `Commercial · ${org}` : "Commercial property"}
    >
      <Building2 className="size-3 shrink-0" aria-hidden />
      <span className="truncate">{org ? `Commercial · ${org}` : "Commercial"}</span>
    </span>
  );
}

export type PropertyTypeFilter = "all" | "commercial" | "residential";

/** All / Commercial / Residential filter with counts. */
export function PropertyTypeFilterBar({
  value,
  onChange,
  counts,
  noun = "items",
}: {
  value: PropertyTypeFilter;
  onChange: (next: PropertyTypeFilter) => void;
  counts: { all: number; commercial: number; residential: number };
  noun?: string;
}) {
  const tabs: { id: PropertyTypeFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "commercial", label: "Commercial" },
    { id: "residential", label: "Residential" },
  ];
  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by property type">
      <span className="text-xs tracking-wide text-muted-foreground uppercase">Property type</span>
      {tabs.map((tab) => {
        const on = value === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(tab.id)}
            className={cn(
              "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-xs",
              on
                ? tab.id === "commercial"
                  ? "bg-secondary text-secondary-foreground"
                  : "bg-primary text-primary-foreground"
                : "bg-card text-muted-foreground shadow-[var(--shadow-border)]",
            )}
          >
            {tab.id === "commercial" ? <Building2 className="size-3" aria-hidden /> : null}
            {tab.label}
            <span className={cn("tabular-nums", on ? "opacity-80" : "text-muted-foreground")}>
              {counts[tab.id]}
            </span>
          </button>
        );
      })}
      <span className="text-xs text-muted-foreground">
        {counts.commercial} commercial {noun}
      </span>
    </div>
  );
}

export function matchesPropertyType(
  row: { property_type?: string | null },
  filter: PropertyTypeFilter,
) {
  if (filter === "all") return true;
  return filter === "commercial" ? isCommercial(row) : !isCommercial(row);
}

export function propertyTypeCounts(rows: { property_type?: string | null }[]) {
  const commercial = rows.filter((r) => isCommercial(r)).length;
  return { all: rows.length, commercial, residential: rows.length - commercial };
}

/**
 * Property Record control: Commercial badge plus a one-click Residential / Commercial
 * toggle and the optional Company / Property Name. `onSave` persists the change.
 */
export function PropertyTypeEditor({
  propertyType,
  organizationName,
  onSave,
}: {
  propertyType?: string | null;
  organizationName?: string | null;
  onSave: (next: { propertyType: PropertyType; organizationName: string | null }) => Promise<unknown>;
}) {
  const saved = normalizePropertyType(propertyType);
  const [busy, setBusy] = useState(false);
  const [org, setOrg] = useState(organizationName ?? "");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setOrg(organizationName ?? "");
  }, [organizationName]);

  async function save(next: PropertyType, nextOrg: string | null) {
    setBusy(true);
    setError(null);
    try {
      await onSave({ propertyType: next, organizationName: nextOrg });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the property type");
    } finally {
      setBusy(false);
    }
  }

  const orgDirty = (org.trim() || null) !== ((organizationName ?? "").trim() || null);
  return (
    <div className="space-y-2 rounded-xl bg-card p-3 shadow-[var(--shadow-border)]">
      <div className="flex flex-wrap items-end gap-3">
        <PropertyTypeToggle value={saved} disabled={busy} onChange={(next) => void save(next, org.trim() || null)} />
        {saved === "commercial" ? (
          <div className="min-w-56 flex-1">
            <OrganizationNameField id="record-organization" value={org} disabled={busy} onChange={setOrg} />
          </div>
        ) : null}
        {saved === "commercial" && orgDirty ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void save("commercial", org.trim() || null)}
            className="min-h-9 rounded-md bg-primary px-3 text-sm text-primary-foreground disabled:opacity-60"
          >
            Save name
          </button>
        ) : null}
        {saved === "commercial" ? <CommercialBadge organizationName={organizationName} /> : null}
      </div>
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
    </div>
  );
}
