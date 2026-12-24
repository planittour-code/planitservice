import { useState } from "react";
import { EstimateSheet } from "@/components/estimate-sheet";
import { ProposalAssistPanel } from "@/components/proposal-assist-panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TakeoffInput } from "@/components/takeoff-fields";
import type { PriceBookItem } from "@/lib/housefile/book";
import {
  ESTIMATE_KEY,
  blankEstimateLine,
  catalogLinesForWork,
  parseEstimateLines,
  seedEstimateLines,
  serializeEstimateLines,
} from "@/lib/housefile/estimate-lines";
import { money } from "@/lib/housefile/format";
import {
  fieldVisible,
  type QuoteLine,
  type WorkType,
} from "@/lib/housefile/quote";
import { cn } from "@/lib/utils";

export function TakeoffForm({
  work,
  paintScope,
  inputs,
  onChange,
  book,
  kits = [],
  startOpenMeasures = false,
  propertyFacts,
  lastJobTitle,
  onSelectWorkId,
}: {
  work: WorkType;
  paintScope?: string;
  inputs: Record<string, string>;
  onChange: (key: string, value: string) => void;
  book: PriceBookItem[];
  startOpenMeasures?: boolean;
  propertyFacts?: Record<string, string>;
  lastJobTitle?: string | null;
  onSelectWorkId?: (workId: string) => void;
  kits?: {
    work_id: string;
    items: {
      name: string;
      description?: string | null;
      qty?: string | null;
      unit?: string | null;
      slot?: string | null;
    }[];
  }[];
}) {
  const [showMeasures, setShowMeasures] = useState(startOpenMeasures);
  const estimate = parseEstimateLines(inputs[ESTIMATE_KEY]);
  const rows = estimate.length > 0 ? estimate : seedEstimateLines(work.id, book, paintScope);
  const catalog = catalogLinesForWork(work.id, kits, paintScope);
  const measureFields = work.fields.filter(
    (field) => field.key !== "paint_scope" && fieldVisible(field, inputs),
  );

  return (
    <section
      id="quote-lines-section"
      tabIndex={-1}
      aria-label={`${work.name} lines and measurements`}
      className="scroll-mt-24 space-y-4 outline-none focus-visible:ring-2 focus-visible:ring-ring/50 rounded-xl"
    >
      <div className="border-b border-border pb-3">
        <h2 className="font-display text-2xl font-semibold tracking-tight">{work.name}</h2>
        <p className="text-sm text-muted-foreground">{work.blurb}</p>
      </div>
      <ProposalAssistPanel
        book={book}
        lines={rows}
        onChangeLines={(next) => onChange(ESTIMATE_KEY, serializeEstimateLines(next))}
        propertyFacts={propertyFacts}
        lastJobTitle={lastJobTitle}
        onSelectWorkId={onSelectWorkId}
      />
      {work.id === "paint" && (
        <div className="space-y-1 max-w-xs">
          <Label htmlFor="paint-scope">Where</Label>
          <select
            id="paint-scope"
            value={paintScope === "exterior" ? "exterior" : "interior"}
            onChange={(e) => {
              const scope = e.target.value;
              onChange("paint_scope", scope);
              onChange(ESTIMATE_KEY, serializeEstimateLines(seedEstimateLines(work.id, book, scope)));
            }}
            className="flex h-9 w-full rounded-md bg-card px-2.5 text-sm shadow-[var(--shadow-border)] outline-none"
          >
            <option value="interior">Interior</option>
            <option value="exterior">Exterior</option>
          </select>
        </div>
      )}
      <EstimateSheet
        book={book}
        catalog={catalog}
        lines={rows.length ? rows : [blankEstimateLine()]}
        onChange={(next) => onChange(ESTIMATE_KEY, serializeEstimateLines(next))}
        workId={work.id}
        paintScope={paintScope}
      />
      {measureFields.length > 0 && (
        <div className="space-y-3">
          <Button type="button" variant="outline" onClick={() => setShowMeasures((v) => !v)}>
            {showMeasures ? "Hide measurements" : "Add measurements"}
          </Button>
          {showMeasures && (
            <div className="grid gap-2 rounded-xl bg-card p-3 shadow-[var(--shadow-border)] sm:grid-cols-2">
              <p className="text-sm text-muted-foreground sm:col-span-2">
                {startOpenMeasures
                  ? "From the homeowner request. Change a number if you measure on site."
                  : "Optional. These write onto the property record. They do not price the lines."}
              </p>
              {measureFields.map((field) => (
                <TakeoffInput
                  key={field.key}
                  field={field}
                  value={inputs[field.key] ?? ""}
                  onChange={(v) => onChange(field.key, v)}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export { TakeoffInput, TakeoffFields } from "@/components/takeoff-fields";

export function QuotePreview({
  lines,
  total,
  sticky = false,
}: {
  lines: QuoteLine[];
  total: number;
  sticky?: boolean;
}) {
  return (
    <aside
      className={cn(
        "relative z-0 h-fit rounded-xl bg-card p-4 shadow-[var(--shadow-border)]",
        sticky && "order-first lg:sticky lg:top-24 lg:z-10 lg:order-none",
      )}
    >
      <p className="text-xs tracking-wide text-muted-foreground uppercase">This quote</p>
      <p className="font-display text-3xl font-medium tabular-nums">{money(total)}</p>
      <ul className="mt-3 space-y-2 text-sm">
        {lines.map((l) => (
          <li
            key={l.name}
            className={cn("flex justify-between gap-3", !l.included && "text-muted-foreground")}
          >
            <span>{l.name}</span>
            <span className="tabular-nums">{l.included ? money(l.qty * l.unit_price) : "—"}</span>
          </li>
        ))}
      </ul>
    </aside>
  );
}
