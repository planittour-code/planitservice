import { Check, Ruler, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { PriceBookItem } from "@/lib/housefile/book";
import { workCategoryLabel } from "@/lib/housefile/catalog";
import type { EstimateLine } from "@/lib/housefile/estimate-lines";
import { money } from "@/lib/housefile/format";
import {
  applyMeasurementsToLines,
  suggestLinesFromPriceBook,
  type SuggestedLine,
  type TypedMeasurements,
} from "@/lib/housefile/proposal-assist";
import { cn } from "@/lib/utils";

function parsePos(raw: string): number | null {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function ProposalAssistPanel({
  book,
  lines,
  onChangeLines,
  propertyFacts,
  lastJobTitle,
  onSelectWorkId,
}: {
  book: PriceBookItem[];
  lines: EstimateLine[];
  onChangeLines: (next: EstimateLine[]) => void;
  propertyFacts?: Record<string, string>;
  lastJobTitle?: string | null;
  onSelectWorkId?: (workId: string) => void;
}) {
  const [linearFt, setLinearFt] = useState("");
  const [squareFt, setSquareFt] = useState("");
  const [squares, setSquares] = useState("");
  const [count, setCount] = useState("");

  const [jobDesc, setJobDesc] = useState("");
  const [assistOpen, setAssistOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [qtyOverrides, setQtyOverrides] = useState<Record<string, string>>({});
  const [priceOverrides, setPriceOverrides] = useState<Record<string, string>>({});

  const measurements: TypedMeasurements = useMemo(
    () => ({
      linearFt: parsePos(linearFt),
      squareFt: parsePos(squareFt),
      squares: parsePos(squares),
      count: parsePos(count),
    }),
    [linearFt, squareFt, squares, count],
  );

  const hasAnyMeasurement = Boolean(
    measurements.linearFt || measurements.squareFt || measurements.squares || measurements.count,
  );

  const suggestion = useMemo(() => {
    if (!jobDesc.trim()) return null;
    return suggestLinesFromPriceBook({
      description: jobDesc,
      book,
      propertyFacts,
      lastJobTitle,
      measurements,
      limit: 10,
    });
  }, [jobDesc, book, propertyFacts, lastJobTitle, measurements]);

  function handleApplyMeasurements() {
    if (!hasAnyMeasurement) {
      toast.error("Enter at least one measurement first");
      return;
    }
    const { lines: next, updatedCount } = applyMeasurementsToLines(lines, measurements);
    if (updatedCount === 0) {
      toast.info("No lines matched those units (lf, sf, sq, ea)");
      return;
    }
    onChangeLines(next);
    toast.success(`Updated quantities on ${updatedCount} ${updatedCount === 1 ? "line" : "lines"}`);
  }

  function toggleSuggested(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function addSelectedLines(candidates: SuggestedLine[]) {
    const picked = candidates.filter((c) => selectedIds.has(c.bookItem.id));
    if (picked.length === 0) {
      toast.error("Select at least one suggested line to add");
      return;
    }
    const additions: EstimateLine[] = picked.map((c) => {
      const qtyStr = qtyOverrides[c.bookItem.id] ?? String(c.qty);
      const priceStr = priceOverrides[c.bookItem.id] ?? (c.unitPrice > 0 ? String(c.unitPrice) : "");
      return {
        id: crypto.randomUUID(),
        bookId: c.bookItem.id,
        item: c.displayName,
        description: c.bookItem.description ?? "",
        qty: qtyStr,
        cost: c.unitCost != null ? String(c.unitCost) : "",
        price: priceStr,
        photos: c.bookItem.photo ? [c.bookItem.photo] : [],
        unit: c.unit,
      };
    });
    const cleanedExisting = lines.filter((l) => l.item.trim() || l.bookId || l.price.trim());
    onChangeLines([...cleanedExisting, ...additions]);
    setSelectedIds(new Set());
    toast.success(`Added ${additions.length} ${additions.length === 1 ? "line" : "lines"} from your price book`);
  }

  return (
    <div className="space-y-3">
      {/* R4.3: Typed Measurements (Measuring Phase A) */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Ruler className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Measurements → Line Quantities</h2>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!hasAnyMeasurement}
            onClick={handleApplyMeasurements}
          >
            Apply to matching lines
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">
          Enter job measurements once to drive line quantities by unit (lf, sf, sq, ea).
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="space-y-1">
            <Label htmlFor="meas-lf" className="text-xs">
              Linear ft (lf)
            </Label>
            <Input
              id="meas-lf"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder="e.g. 140"
              value={linearFt}
              onChange={(e) => setLinearFt(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="meas-sf" className="text-xs">
              Square ft (sf)
            </Label>
            <Input
              id="meas-sf"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder="e.g. 2400"
              value={squareFt}
              onChange={(e) => setSquareFt(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="meas-sq" className="text-xs">
              Squares (sq)
            </Label>
            <Input
              id="meas-sq"
              type="number"
              inputMode="decimal"
              min={0}
              step="any"
              placeholder="e.g. 24"
              value={squares}
              onChange={(e) => setSquares(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="meas-count" className="text-xs">
              Count (ea)
            </Label>
            <Input
              id="meas-count"
              type="number"
              inputMode="numeric"
              min={0}
              step="1"
              placeholder="e.g. 6"
              value={count}
              onChange={(e) => setCount(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* R4.2: Review-first Price-Book Assist */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sparkles className="size-4 text-muted-foreground" />
            <h2 className="text-sm font-semibold">Proposal Assist (from your price book)</h2>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setAssistOpen((v) => !v)}
          >
            {assistOpen ? "Hide" : "Describe job to suggest lines"}
          </Button>
        </div>
        {assistOpen && (
          <div className="mt-3 space-y-3">
            <div className="space-y-1">
              <Label htmlFor="assist-desc" className="text-xs">
                Job description (type or dictate — include measurements like "140 lf gutters, 4 downspouts")
              </Label>
              <Textarea
                id="assist-desc"
                rows={3}
                value={jobDesc}
                onChange={(e) => setJobDesc(e.target.value)}
                placeholder="e.g. Replace 140 lf of 6 inch aluminum gutters, 4 downspouts, roll lock gutter guards, and paint fascia"
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Review-first: suggests only items from this shop&apos;s active price book and never invents
              prices or sends a proposal. Review and edit every line before adding.
            </p>

            {suggestion && suggestion.lines.length > 0 && (
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">
                    Suggested category:{" "}
                    <strong className="text-foreground">
                      {suggestion.suggestedCategory
                        ? workCategoryLabel(suggestion.suggestedCategory)
                        : "General / Other"}
                    </strong>
                    {" · "}
                    {suggestion.lines.length} matching price-book{" "}
                    {suggestion.lines.length === 1 ? "line" : "lines"}
                  </span>
                  {suggestion.suggestedCategory && onSelectWorkId && (
                    <button
                      type="button"
                      className="underline"
                      onClick={() => {
                        const map: Record<string, string> = {
                          gutters: "gutters",
                          paint: "paint",
                          roofing: "roof",
                          siding: "siding",
                          decks: "deck",
                          windows: "windows",
                          drainage: "drainage",
                          flooring: "flooring",
                        };
                        const mapped = map[suggestion.suggestedCategory!];
                        if (mapped) onSelectWorkId(mapped);
                      }}
                    >
                      Jump to {workCategoryLabel(suggestion.suggestedCategory)}
                    </button>
                  )}
                </div>

                <ul className="divide-y divide-border overflow-hidden rounded-lg border border-border">
                  {suggestion.lines.map((c) => {
                    const checked = selectedIds.has(c.bookItem.id);
                    const qtyVal = qtyOverrides[c.bookItem.id] ?? String(c.qty);
                    const priceVal =
                      priceOverrides[c.bookItem.id] ?? (c.unitPrice > 0 ? String(c.unitPrice) : "");
                    return (
                      <li
                        key={c.bookItem.id}
                        className={cn(
                          "flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between",
                          checked && "bg-muted/40",
                        )}
                      >
                        <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSuggested(c.bookItem.id)}
                            className="mt-1 size-4 accent-primary"
                          />
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium">{c.displayName}</span>
                            <span className="block text-xs text-muted-foreground">
                              {workCategoryLabel(c.category)} · {c.unit}
                              {c.unitPrice > 0 ? ` · Book ${money(c.unitPrice)}` : " · Set price"}
                            </span>
                          </span>
                        </label>
                        <div className="flex items-center gap-2 pl-6 sm:pl-0">
                          <Input
                            aria-label={`Qty for ${c.displayName}`}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="any"
                            value={qtyVal}
                            onChange={(e) =>
                              setQtyOverrides((prev) => ({ ...prev, [c.bookItem.id]: e.target.value }))
                            }
                            className="h-8 w-20 text-xs"
                            placeholder="Qty"
                          />
                          <Input
                            aria-label={`Price for ${c.displayName}`}
                            type="number"
                            inputMode="decimal"
                            min={0}
                            step="any"
                            value={priceVal}
                            onChange={(e) =>
                              setPriceOverrides((prev) => ({ ...prev, [c.bookItem.id]: e.target.value }))
                            }
                            className="h-8 w-24 text-xs"
                            placeholder="Price"
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setSelectedIds(new Set(suggestion.lines.map((c) => c.bookItem.id)))
                    }
                  >
                    <Check className="size-3.5" />
                    Select all
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    disabled={selectedIds.size === 0}
                    onClick={() => addSelectedLines(suggestion.lines)}
                  >
                    Add {selectedIds.size > 0 ? `${selectedIds.size} ` : ""}selected to quote
                  </Button>
                </div>
              </div>
            )}

            {jobDesc.trim() && suggestion && suggestion.lines.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No close matches in your price book yet. Try product keywords like "gutter", "downspout",
                "paint", "fascia", "shingle", or "drain".
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
