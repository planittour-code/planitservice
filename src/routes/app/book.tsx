import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Camera, ChevronDown, ChevronRight, Download, Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BOOK_SLOTS,
  bookCsvTemplate,
  bookLabel,
  blockingPriceIssues,
  parseBookPhoto,
  parseMoney,
  priceIssues,
  slotsForOfferedWork,
  type BookSlot,
  type BookSlotId,
  type PriceBookItem,
} from "@/lib/housefile/book";
import {
  cleanDisplayManufacturer,
  cleanDisplayName,
  cleanDisplaySku,
  exportCompleteCatalogCsv,
  groupCatalogByCategory,
  storedWorkCategory,
  WORK_CATEGORIES,
  workCategoryForItem,
  workCategoryLabel,
  type WorkCategoryId,
} from "@/lib/housefile/catalog";
import { money } from "@/lib/housefile/format";
import { compressImage } from "@/lib/housefile/image";
import { WorkKitEditor } from "@/components/work-kit-editor";
import { shopCsvTemplate } from "@/lib/housefile/kits";
import { workTypesFor } from "@/lib/housefile/quote";
import {
  archivePriceBookItem,
  getDashboard,
  importPriceBookCsv,
  listPriceBook,
  setPriceBookWorkCategory,
  upsertPriceBookItem,
} from "@/lib/housefile/server";
import { cn } from "@/lib/utils";

/** Select value that clears a stored category reassignment (back to the name rules). */
const AUTO_CATEGORY = "__auto__";

export const Route = createFileRoute("/app/book")({ component: PriceBookPage });

function PriceBookPage() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["price-book"], queryFn: () => listPriceBook() });
  const dash = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboard() });
  const [filter, setFilter] = useState("");
  const [openCategories, setOpenCategories] = useState<Set<WorkCategoryId>>(() => new Set());
  const [editing, setEditing] = useState<Partial<PriceBookItem> | "new" | null>(null);
  const [csv, setCsv] = useState("");
  const offered = dash.data ? workTypesFor(dash.data.company.trades) : [];
  const offeredSlots = useMemo(() => slotsForOfferedWork(offered.map((w) => w.id)), [offered]);

  // R1.4: Show every active price_book row across all categories, even if trade isn't in offered trades.
  const activeItems = useMemo(
    () => (q.data?.items ?? []).filter((i) => i.active !== false),
    [q.data],
  );

  // R1 & R2: Shared work categories across Painting Plus & Gutters Plus + one search across all categories.
  const grouped = useMemo(
    () => groupCatalogByCategory(activeItems, filter),
    [activeItems, filter],
  );

  const visibleCount = useMemo(
    () => grouped.reduce((sum, g) => sum + g.items.length, 0),
    [grouped],
  );

  const isSearching = filter.trim().length > 0;

  const health = useMemo(() => {
    let missing = 0;
    let errors = 0;
    let warns = 0;
    for (const item of activeItems) {
      const issues = priceIssues(item);
      if (issues.some((i) => i.code === "missing_cost")) missing += 1;
      if (issues.some((i) => i.severity === "error")) errors += 1;
      else if (issues.some((i) => i.severity === "warn")) warns += 1;
    }
    return { missing, errors, warns };
  }, [activeItems]);

  const save = useMutation({
    mutationFn: (row: {
      id?: string;
      trade: string;
      slot: string;
      manufacturer: string;
      product_name: string;
      sku: string;
      color: string;
      unit: string;
      cost: string;
      sell: string;
      warranty_years: string;
      warranty_terms: string;
      description?: string;
      photo?: string | null;
    }) => upsertPriceBookItem({ data: row }),
    onSuccess: () => {
      toast.success("Product saved");
      setEditing(null);
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });

  // R1.3: per-row category reassignment. Writes only price_book.work_category;
  // null clears it so the automatic name-rule category applies again.
  const reassignCategory = useMutation({
    mutationFn: ({ id, workCategory }: { id: string; workCategory: WorkCategoryId | null }) =>
      setPriceBookWorkCategory({ data: { id, work_category: workCategory } }),
    onSuccess: (res) => {
      toast.success(res.work_category ? "Category saved" : "Category set back to automatic");
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not change category"),
  });

  const remove = useMutation({
    mutationFn: (id: string) => archivePriceBookItem({ data: id }),
    onSuccess: () => {
      toast.success("Archived");
      void q.refetch();
    },
  });

  const upload = useMutation({
    mutationFn: () => importPriceBookCsv({ data: csv }),
    onSuccess: (res) => {
      toast.success(
        res.kits > 0
          ? `${res.count} catalog rows · ${res.kits} sub-categories`
          : `${res.count} rows in materials`,
      );
      setCsv("");
      void q.refetch();
      void queryClient.invalidateQueries({ queryKey: ["work-kits"] });
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not import"),
  });

  function toggleCategory(id: WorkCategoryId) {
    setOpenCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function expandAll() {
    setOpenCategories(new Set(grouped.map((g) => g.category.id)));
  }

  function collapseAll() {
    setOpenCategories(new Set());
  }

  function downloadCompleteList() {
    const content = exportCompleteCatalogCsv(activeItems);
    const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "planitservice-complete-catalog.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${activeItems.length} active products`);
  }

  const canEdit = Boolean(q.data);
  const owner = q.data?.role === "owner";
  const editingId = editing && editing !== "new" ? editing.id : undefined;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-border pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">Materials & Price Book</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            One shared catalog grouped by work type across every trade. Cost and sell stay in the shop.
            {!owner ? " Your changes stay on your page." : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={downloadCompleteList}
            disabled={activeItems.length === 0}
          >
            <Download className="size-4" />
            Download complete list ({activeItems.length})
          </Button>
          {canEdit && (
            <Button type="button" onClick={() => setEditing("new")}>
              Add a product
            </Button>
          )}
        </div>
      </div>

      {canEdit && <WorkKitEditor owner={canEdit} />}

      {/* Catalog Toolbar */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold">Products by work category</h2>
            <p className="text-sm text-muted-foreground">
              {isSearching
                ? `Showing ${visibleCount} matching ${visibleCount === 1 ? "product" : "products"} across ${grouped.length} ${grouped.length === 1 ? "category" : "categories"}.`
                : `${activeItems.length} active products across ${grouped.length} work categories. Click any category to open its list.`}
            </p>
          </div>
          {grouped.length > 0 && !isSearching && (
            <div className="flex items-center gap-2 text-xs">
              <Button type="button" variant="ghost" size="sm" onClick={expandAll}>
                Expand all
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={collapseAll}>
                Collapse all
              </Button>
            </div>
          )}
        </div>

        {(health.errors > 0 || health.missing > 0 || health.warns > 0) && (
          <div className="rounded-lg border border-border bg-card px-4 py-3 text-sm">
            {health.errors > 0 && (
              <span className="font-medium text-destructive">
                {health.errors}{" "}
                {health.errors === 1 ? "product has a bad price" : "products have bad prices"}.{" "}
              </span>
            )}
            {health.missing > 0 && (
              <span>
                {health.missing}{" "}
                {health.missing === 1 ? "product has no cost" : "products have no cost"}. Sales will
                propose one before sending.{" "}
              </span>
            )}
            {health.missing === 0 && health.warns > 0 && (
              <span className="text-muted-foreground">
                {health.warns}{" "}
                {health.warns === 1 ? "price looks off" : "prices look off"} for this kind of product.
              </span>
            )}
          </div>
        )}

        {/* Unified search across all categories */}
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search all products"
            placeholder="Search all products by name, description, manufacturer, SKU, or category…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-10 pl-9 pr-9"
          />
          {filter && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setFilter("")}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          )}
        </div>

        {editing === "new" && canEdit && (
          <BookForm
            key="new"
            initial={null}
            slots={offeredSlots}
            pending={save.isPending}
            onCancel={() => setEditing(null)}
            onSave={(row) => save.mutate(row)}
          />
        )}

        {/* Category dropdowns (collapsed by default, auto-expanded while searching) */}
        <div className="space-y-2.5">
          {grouped.map(({ category, items: rows }) => {
            const isOpen = isSearching || openCategories.has(category.id) || rows.some((r) => r.id === editingId);
            return (
              <section
                key={category.id}
                className="overflow-hidden rounded-xl border border-border bg-card shadow-xs"
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleCategory(category.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                >
                  <span className="flex items-center gap-2.5">
                    {isOpen ? (
                      <ChevronDown className="size-4 text-muted-foreground" />
                    ) : (
                      <ChevronRight className="size-4 text-muted-foreground" />
                    )}
                    <span className="font-medium text-foreground">{category.label}</span>
                  </span>
                  <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                    {rows.length} {rows.length === 1 ? "item" : "items"}
                  </span>
                </button>

                {isOpen && (
                  <div className="border-t border-border">
                    {/* Desktop table header */}
                    <div className="hidden grid-cols-[minmax(0,2.2fr)_minmax(8rem,1fr)_5rem_6rem_6rem_auto] items-center gap-3 border-b border-border bg-muted/40 px-4 py-2 text-xs font-medium tracking-wide text-muted-foreground uppercase md:grid">
                      <span>Product</span>
                      <span>Category</span>
                      <span>Unit</span>
                      <span className="text-right">Cost</span>
                      <span className="text-right">Sell</span>
                      <span className="text-right">Actions</span>
                    </div>
                    <ul className="divide-y divide-border">
                      {rows.map((item) => {
                        const displayName = cleanDisplayName(item.product_name);
                        const displayMfg = cleanDisplayManufacturer(item.manufacturer);
                        const displaySku = cleanDisplaySku(item.sku);
                        const currentCat = workCategoryForItem(item);
                        const rowIssues = priceIssues(item);
                        return (
                          <li
                            key={item.id}
                            className={cn(
                              "min-w-0",
                              editingId === item.id ? "bg-muted/50 p-4" : "px-4 py-3 hover:bg-muted/20",
                            )}
                          >
                            {editingId === item.id && canEdit ? (
                              <BookForm
                                key={item.id}
                                initial={item}
                                slots={offeredSlots}
                                pending={save.isPending}
                                onCancel={() => setEditing(null)}
                                onSave={(row) => save.mutate(row)}
                              />
                            ) : (
                              <div className="grid gap-3 md:grid-cols-[minmax(0,2.2fr)_minmax(8rem,1fr)_5rem_6rem_6rem_auto] md:items-center">
                                {/* Product name, photo, metadata */}
                                <div className="flex min-w-0 items-start gap-3">
                                  {item.photo ? (
                                    <img
                                      src={item.photo}
                                      alt=""
                                      className="mt-0.5 size-10 shrink-0 rounded-md border border-border object-cover"
                                    />
                                  ) : null}
                                  <div className="min-w-0">
                                    <p className="truncate font-medium text-foreground">{displayName}</p>
                                    {(displayMfg || item.color || displaySku) && (
                                      <p className="truncate text-xs text-muted-foreground">
                                        {[displayMfg, item.color, displaySku ? `SKU ${displaySku}` : null]
                                          .filter(Boolean)
                                          .join(" · ")}
                                      </p>
                                    )}
                                    {item.description && (
                                      <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                        {item.description}
                                      </p>
                                    )}
                                    {rowIssues[0] && (
                                      <p
                                        className={cn(
                                          "mt-0.5 text-xs",
                                          rowIssues[0].severity === "error"
                                            ? "text-destructive"
                                            : "text-amber-700 dark:text-amber-400",
                                        )}
                                      >
                                        {rowIssues[0].message}
                                      </p>
                                    )}
                                  </div>
                                </div>

                                {/* Work category: stored reassignment if set, else name rules */}
                                {canEdit ? (
                                  <div>
                                    <label className="sr-only" htmlFor={"cat-" + item.id}>
                                      Work category for {displayName}
                                    </label>
                                    <select
                                      id={"cat-" + item.id}
                                      value={currentCat}
                                      disabled={reassignCategory.isPending}
                                      onChange={(e) => {
                                        const next = e.target.value;
                                        if (next === AUTO_CATEGORY) {
                                          reassignCategory.mutate({ id: item.id, workCategory: null });
                                        } else if (next !== currentCat) {
                                          reassignCategory.mutate({
                                            id: item.id,
                                            workCategory: next as WorkCategoryId,
                                          });
                                        }
                                      }}
                                      className="h-8 w-full rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
                                    >
                                      {storedWorkCategory(item.work_category) && (
                                        <option value={AUTO_CATEGORY}>Automatic (by product name)</option>
                                      )}
                                      {WORK_CATEGORIES.map((c) => (
                                        <option key={c.id} value={c.id}>
                                          {c.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                ) : (
                                  <div className="text-xs text-muted-foreground md:text-sm">
                                    <span className="md:hidden">Category: </span>
                                    {workCategoryLabel(currentCat)}
                                  </div>
                                )}

                                {/* Unit / Cost / Sell */}
                                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm tabular-nums md:contents">
                                  <span className="text-xs text-muted-foreground md:text-sm">
                                    <span className="md:hidden">Unit: </span>
                                    {item.unit}
                                  </span>
                                  <span className="md:text-right">
                                    <span className="text-xs text-muted-foreground md:hidden">Cost: </span>
                                    {item.cost != null ? money(item.cost) : "—"}
                                  </span>
                                  <span className="font-medium md:text-right">
                                    <span className="text-xs font-normal text-muted-foreground md:hidden">
                                      Sell:{" "}
                                    </span>
                                    {item.sell != null ? money(item.sell) : "—"}
                                  </span>
                                </div>

                                {/* Actions */}
                                {canEdit && (
                                  <div className="flex shrink-0 items-center justify-end gap-1.5">
                                    <ProductPhotoButton
                                      hasPhoto={Boolean(item.photo)}
                                      disabled={save.isPending}
                                      onPick={(photo) =>
                                        save.mutate({
                                          id: item.id,
                                          trade: item.trade,
                                          slot: item.slot,
                                          manufacturer: item.manufacturer ?? "",
                                          product_name: item.product_name,
                                          sku: item.sku ?? "",
                                          color: item.color ?? "",
                                          unit: item.unit,
                                          cost: item.cost != null ? String(item.cost) : "",
                                          sell: item.sell != null ? String(item.sell) : "",
                                          warranty_years:
                                            item.warranty_years != null ? String(item.warranty_years) : "",
                                          warranty_terms: item.warranty_terms ?? "",
                                          description: item.description ?? "",
                                          photo,
                                        })
                                      }
                                    />
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="outline"
                                      onClick={() => setEditing(item)}
                                    >
                                      Edit
                                    </Button>
                                    <Button
                                      type="button"
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => remove.mutate(item.id)}
                                    >
                                      Archive
                                    </Button>
                                  </div>
                                )}
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}
              </section>
            );
          })}

          {!q.isLoading && grouped.length === 0 && (
            <div className="rounded-xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
              {isSearching
                ? `No products match "${filter.trim()}".`
                : "No active products yet. Add a product or import a catalog CSV below."}
            </div>
          )}
        </div>
      </section>

      {canEdit && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-5 shadow-xs">
          <div>
            <h2 className="font-display text-base font-semibold">Import catalog (CSV)</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              A kit row needs sub_category and item. A product row needs product_name. Both can live on
              the same row. The older trade / product_name file still imports as materials only.
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            <button type="button" className="underline" onClick={() => setCsv(shopCsvTemplate())}>
              Paste the Gutters catalog
            </button>
            {" · "}
            <button type="button" className="underline" onClick={() => setCsv(bookCsvTemplate())}>
              Short sample
            </button>
          </p>
          <textarea
            value={csv}
            onChange={(e) => setCsv(e.target.value)}
            rows={6}
            className="w-full rounded-md border border-input bg-background p-3 font-mono text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
            placeholder="work_category,sub_category,item,description,qty,unit,manufacturer,product_name,sku,color,cost,sell,warranty_years,warranty_terms"
          />
          <Button
            type="button"
            disabled={!csv.trim() || upload.isPending}
            onClick={() => upload.mutate()}
          >
            {upload.isPending ? "Importing…" : "Import catalog"}
          </Button>
        </section>
      )}

      <p className="text-sm text-muted-foreground">
        Dealer login (ABC, Beacon, SW) writes into this same list. Not wired yet.{" "}
        <Link to="/app/settings" className="underline">
          Team
        </Link>{" "}
        is under shop settings.
      </p>
    </div>
  );
}

function BookForm({
  initial,
  slots,
  pending,
  onCancel,
  onSave,
}: {
  initial: Partial<PriceBookItem> | null;
  slots: BookSlot[];
  pending: boolean;
  onCancel: () => void;
  onSave: (row: {
    id?: string;
    trade: string;
    slot: string;
    manufacturer: string;
    product_name: string;
    sku: string;
    color: string;
    unit: string;
    cost: string;
    sell: string;
    warranty_years: string;
    warranty_terms: string;
    description?: string;
    photo?: string | null;
  }) => void;
}) {
  const slotChoices = slots.length ? slots : BOOK_SLOTS;
  const [slot] = useState<BookSlotId>(
    (initial?.slot as BookSlotId) || slotChoices[0]?.id || "gutter",
  );
  const def = BOOK_SLOTS.find((s) => s.id === slot) ?? slotChoices[0]!;
  const [manufacturer, setManufacturer] = useState(initial?.manufacturer ?? "");
  const [product, setProduct] = useState(initial?.product_name ?? "");
  const [sku, setSku] = useState(initial?.sku ?? "");
  const [color, setColor] = useState(initial?.color ?? "");
  const [unit, setUnit] = useState(initial?.unit || (initial ? def.unit : ""));
  const [cost, setCost] = useState(initial?.cost != null ? String(initial.cost) : "");
  const [sell, setSell] = useState(initial?.sell != null ? String(initial.sell) : "");
  const [years, setYears] = useState(
    initial?.warranty_years != null ? String(initial.warranty_years) : "",
  );
  const [terms, setTerms] = useState(initial?.warranty_terms ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [photo, setPhoto] = useState<string | null>(parseBookPhoto(initial?.photo));
  const photoInput = useRef<HTMLInputElement>(null);
  const [issues, setIssues] = useState(() =>
    priceIssues({
      slot,
      unit: initial?.unit || (initial ? def.unit : ""),
      cost: initial?.cost ?? null,
      sell: initial?.sell ?? null,
    }),
  );

  function check(nextCost = cost, nextSell = sell, nextSlot = slot, nextUnit = unit) {
    const list = priceIssues({
      slot: nextSlot,
      unit: nextUnit,
      cost: parseMoney(nextCost),
      sell: parseMoney(nextSell),
    });
    setIssues(list);
    return list;
  }

  const heading = initial?.id
    ? `Editing ${bookLabel(initial as PriceBookItem)}`
    : "New product";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (check().some((i) => i.severity === "error")) return;
        onSave({
          id: initial?.id,
          // Keep the stored trade on edit; new products get the slot's normal trade.
          trade: initial?.id ? (initial.trade ?? def.trade) : def.trade,
          slot,
          manufacturer,
          product_name: product,
          sku,
          color,
          unit,
          cost,
          sell,
          warranty_years: years,
          warranty_terms: terms,
          description,
          photo,
        });
      }}
      className="grid gap-3 rounded-xl border border-border bg-card p-4 shadow-xs sm:grid-cols-2"
    >
      <p className="font-medium sm:col-span-2">{heading}</p>
      <Field label="Product" value={product} onChange={setProduct} placeholder="6 in. K-Style Aluminum Gutter" />
      <Field label="Manufacturer" value={manufacturer} onChange={setManufacturer} placeholder="Sherwin-Williams" />
      <Field label="Color" value={color} onChange={setColor} placeholder="White" />
      <Field label="SKU" value={sku} onChange={setSku} placeholder="SW-7008" />
      <Field
        label="Unit"
        value={unit}
        onChange={(v) => {
          setUnit(v);
          check(cost, sell, slot, v);
        }}
        placeholder="lf, sf, sq, ea"
      />
      <Field
        label="Cost"
        value={cost}
        onChange={(v) => {
          setCost(v);
          check(v, sell);
        }}
        placeholder="0.00"
      />
      <Field
        label="Sell"
        value={sell}
        onChange={(v) => {
          setSell(v);
          check(cost, v);
        }}
        placeholder="0.00"
      />
      <Field label="Warranty years" value={years} onChange={setYears} placeholder="10" />
      <Field label="Warranty terms" value={terms} onChange={setTerms} placeholder="Workmanship & material" />
      <div className="space-y-0.5 sm:col-span-2">
        <Label htmlFor="book-description">Description</Label>
        <Textarea
          id="book-description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Scope text that lands on the proposal line"
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <Label>Product photo</Label>
        <div className="flex flex-wrap items-center gap-3">
          {photo && (
            <div className="relative">
              <img
                src={photo}
                alt=""
                className="size-16 rounded-md border border-border object-cover"
              />
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => setPhoto(null)}
                className="absolute -top-1.5 -right-1.5 rounded-full bg-card p-0.5 shadow"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}
          <Button type="button" size="sm" variant="outline" onClick={() => photoInput.current?.click()}>
            <Camera className="size-4" />
            {photo ? "Change photo" : "Add photo"}
          </Button>
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              void compressImage(file, 1000)
                .then(setPhoto)
                .catch((err) => toast.error(err instanceof Error ? err.message : "Could not read photo"));
            }}
          />
        </div>
      </div>
      {issues.length > 0 && (
        <ul className="space-y-1 sm:col-span-2">
          {issues.map((issue) => (
            <li
              key={issue.code}
              className={cn(
                "text-xs",
                issue.severity === "error"
                  ? "text-destructive"
                  : "text-amber-700 dark:text-amber-400",
              )}
            >
              {issue.message}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button
          type="submit"
          disabled={
            pending ||
            !product.trim() ||
            blockingPriceIssues({ slot, cost: parseMoney(cost), sell: parseMoney(sell) }).length > 0
          }
        >
          {pending ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function ProductPhotoButton({
  hasPhoto,
  disabled,
  onPick,
}: {
  hasPhoto: boolean;
  disabled?: boolean;
  onPick: (photo: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => input.current?.click()}
      >
        <Camera className="size-4" />
        <span className="hidden sm:inline">{hasPhoto ? "Photo" : "Photo"}</span>
      </Button>
      <input
        ref={input}
        type="file"
        accept="image/*"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          void compressImage(file, 1000)
            .then(onPick)
            .catch((err) => toast.error(err instanceof Error ? err.message : "Could not read photo"));
        }}
      />
    </>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  const id = label.toLowerCase().replace(/\s+/g, "-");
  return (
    <div className="space-y-0.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
