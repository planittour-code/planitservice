import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import {
  MissingFactsPreview,
  PhotoGrid,
  SectionRule,
} from "@/components/house-panels";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LiveMapGallery } from "@/components/live-map-gallery";
import {
  estimateGalleryPhotos,
  isSavedMapPhoto,
  uploadedPhotos,
} from "@/lib/housefile/live-map-gallery";
import { InvoiceDoc } from "@/components/invoice-doc";
import { Mark } from "@/components/logo";
import { estimateEmailCopy } from "@/lib/housefile/estimate-email";
import { lineShowsInstalledProduct, lineShowsQuantity, optionLabel } from "@/lib/housefile/estimate-lines";
import { money, shortDateTime } from "@/lib/housefile/format";
import { isDrainageInvoice } from "@/lib/housefile/invoice";
import {
  checkoutAmount,
  customerCode,
  mxPaymentUrl,
  normalizePaymentLink,
  paymentInvoiceNumber,
  paymentSchedule,
  paymentTermLabel,
} from "@/lib/housefile/payment";
import { SalesSeatPicker } from "@/components/sales-seat-picker";
import { QuoteAcceptanceWizard } from "@/components/quote-acceptance-wizard";
import { SoldDateMover } from "@/components/shop-schedule";
import {
  acceptProposalPublic,
  addContractorMessage,
  addHomeownerMessage,
  draftCoverNote,
  listTeam,
  sendEstimateToHomeowner,
  reviseProposalPublic,
  updateProposalMeta,
  upsertProposalItem,
} from "@/lib/housefile/server";
import { sundayOfWeek } from "@/lib/housefile/maintain";
import { estimateBrandLogo, parseTradeLogos, shopLogoChoices } from "@/lib/housefile/quote";
import type { ProposalBundle, ProposalItem, ProposalMessage } from "@/lib/housefile/types";
import { cn } from "@/lib/utils";

export function ProposalTotals({
  items,
}: {
  items: ProposalItem[];
}) {
  const included = items.filter((i) => i.included);
  const total = included.reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  const skipped = items.filter((i) => !i.included).reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  return (
    <div className="flex flex-col items-end gap-1">
      {skipped > 0 && (
        <p className="text-sm text-muted-foreground">
          Optional not included {money(skipped)}
        </p>
      )}
      <p className="font-display text-2xl font-medium tabular-nums">{money(total)}</p>
    </div>
  );
}

export function ProposalDoc({
  bundle,
  mode,
  shopRole,
  onChanged,
}: {
  bundle: ProposalBundle;
  mode: "homeowner" | "contractor" | "accepted";
  shopRole?: "owner" | "sales";
  onChanged: () => void;
}) {
  const navigate = useNavigate();
  const { proposal, items, messages, property, company, house, salesReps } = bundle;
  const brandLogo = estimateBrandLogo({
    tradeLogos: parseTradeLogos(company.trade_logos),
    templateId: proposal.template_id,
    title: proposal.title,
    shopLogo: company.logo_src,
    chosen: proposal.logo_src,
  });
  const includedTotal = items.filter((i) => i.included).reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  const payHref = mxPaymentUrl(normalizePaymentLink(proposal.payment_link || company.payment_link), {
    amount: checkoutAmount(includedTotal, company.payment_terms),
    invoiceNumber: paymentInvoiceNumber(proposal.id),
    customerCode: customerCode(property.invite_token),
    name: property.homeowner_name,
    email: property.homeowner_email,
    phone: property.homeowner_phone,
    address: property.address_line,
    city: property.city,
    state: property.state,
    zip: property.zip,
  });
  const locked = proposal.status === "completed" || mode === "accepted";
  const notesOpen = items.some((item) => item.review_status === "change_review");
  const editMode: "homeowner" | "contractor" = mode === "contractor" ? "contractor" : "homeowner";
  const showInvoice = isDrainageInvoice(proposal.title);

  // Wizard #2 only while the customer can still accept (not accepted/completed, not the shop view).
  const awaitsAcceptance =
    mode === "homeowner" && proposal.status !== "accepted" && proposal.status !== "completed";
  const guide = awaitsAcceptance ? (
    <QuoteAcceptanceWizard bundle={bundle} onChanged={onChanged} />
  ) : null;

  if (showInvoice) {
    return (
      <>
        {guide}
      <article id="quote-scope" className="scroll-mt-4 space-y-8">
        {mode === "contractor" ? <SentEstimateCard bundle={bundle} /> : null}
        {mode === "contractor" && !locked ? (
          <ContractorMeta bundle={bundle} onChanged={onChanged} />
        ) : null}
        <InvoiceDoc bundle={bundle} showLinePrices={mode === "contractor"} showPay={mode !== "contractor"} />
        {notesOpen ? (
          <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm font-medium text-warning">
            Notes are still open. The estimate stays in review until they are accepted.
          </p>
        ) : null}
        {mode === "homeowner" && !locked ? (
          <div id="quote-agreement" className="scroll-mt-4 space-y-3 rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-sm tracking-wide text-muted-foreground uppercase">Agreement</p>
                <p className="text-sm text-muted-foreground">Accept this invoice to start work.</p>
              </div>
              <p className="font-display text-2xl font-medium tabular-nums">{money(includedTotal)}</p>
            </div>
            <Button
              className="min-h-12 w-full"
              disabled={notesOpen}
              onClick={async () => {
                if (notesOpen) return;
                try {
                  if (proposal.status !== "accepted" && proposal.status !== "completed") {
                    await acceptProposalPublic({ data: { token: proposal.share_token } });
                  }
                  void navigate({
                    to: "/p/$token/accepted",
                    params: { token: proposal.share_token },
                  });
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Resolve the open notes first");
                }
              }}
            >
              {notesOpen ? "Notes still open" : "Accept proposal"}
            </Button>
          </div>
        ) : null}
        {mode === "contractor" && proposal.status === "accepted" ? (
          <SoldHoldBar
            proposalId={proposal.id}
            acceptedAt={proposal.accepted_at}
            scheduledOn={proposal.scheduled_on}
            scheduledNote={proposal.scheduled_note}
            onChanged={onChanged}
          />
        ) : null}
        {mode === "contractor" ? (
          <ContractorNotesAndSend bundle={bundle} locked={locked} onChanged={onChanged} />
        ) : null}
      </article>
      </>
    );
  }

  return (
    <>
      {guide}
    <article id="quote-scope" className="scroll-mt-4 space-y-8">
      {mode === "contractor" ? <SentEstimateCard bundle={bundle} /> : null}
      <header className="space-y-5">
        <div>
          <p className="font-display text-3xl font-medium tracking-tight md:text-4xl">
            {property.homeowner_name}
          </p>
          <p className="mt-1 text-muted-foreground">
            {property.address_line}, {property.city}, {property.state} {property.zip}
          </p>
        </div>

        {mode === "contractor" && proposal.sent_at ? null : <EstimateHero bundle={bundle} />}

        <div className="flex items-center gap-3">
          {brandLogo ? (
            <img
              src={brandLogo}
              alt=""
              className="size-14 shrink-0 rounded-lg object-contain shadow-[var(--shadow-border)]"
            />
          ) : (
            <Mark className="size-14 shrink-0" />
          )}
          <div>
            <p className="text-sm tracking-wide text-muted-foreground uppercase">
              {mode === "homeowner" ? `Estimate from ${company.name}` : company.name}
            </p>
            <p className="font-medium">{proposal.title}</p>
          </div>
        </div>

        {proposal.cover_note ? (
          <div className="space-y-1">
            <p className="max-w-2xl whitespace-pre-wrap text-base leading-relaxed">{proposal.cover_note}</p>
            {mode === "contractor" && proposal.sent_at && !locked ? (
              <p className="text-xs text-muted-foreground">
                Already sent. Edits to the title or cover note reach the customer after you click Re-send estimate.
              </p>
            ) : null}
          </div>
        ) : mode === "contractor" && proposal.sent_at && !locked ? (
          <p className="text-xs text-muted-foreground">
            Already sent. Edits to the title or cover note reach the customer after you click Re-send estimate.
          </p>
        ) : null}

        {mode === "contractor" && proposal.sent_at ? null : (salesReps ?? []).length ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {(salesReps ?? []).length ? (
              <div className="space-y-1">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  {(salesReps ?? []).length > 1 ? "Salespeople" : "Salesperson"}
                </p>
                {(salesReps ?? []).map((rep) => (
                  <p key={rep.email || rep.name} className="text-sm">
                    <span className="font-medium">{rep.name}</span>
                    {rep.email ? (
                      <>
                        {" · "}
                        <a className="underline underline-offset-4" href={`mailto:${rep.email}`}>
                          {rep.email}
                        </a>
                      </>
                    ) : null}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {notesOpen ? (
          <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm font-medium text-warning">
            Notes are still open. The estimate stays in review until they are accepted.
          </p>
        ) : null}

        {mode === "contractor" && !proposal.sent_at && (
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={notesOpen ? "revised" : proposal.status} />
          </div>
        )}

        {mode === "contractor" && proposal.status === "accepted" ? (
          <SoldHoldBar
            proposalId={proposal.id}
            acceptedAt={proposal.accepted_at}
            scheduledOn={proposal.scheduled_on}
            scheduledNote={proposal.scheduled_note}
            onChanged={onChanged}
          />
        ) : null}
      </header>

      {mode === "contractor" && !locked && (
        <ContractorMeta bundle={bundle} onChanged={onChanged} />
      )}

      <ul className="space-y-3">
        {items.filter((item) => !item.option_id).map((item) => (
          <ProposalLine
            key={item.id}
            item={item}
            mode={editMode}
            token={proposal.share_token}
            proposalId={proposal.id}
            locked={locked}
            canEdit={shopRole === "owner"}
            onChanged={onChanged}
          />
        ))}
      </ul>
      <OptionGroups
        items={items}
        mode={editMode}
        token={proposal.share_token}
        locked={locked}
        onChanged={onChanged}
      />

      {mode === "contractor" && !locked && <AddLine proposalId={proposal.id} onChanged={onChanged} />}

      <ProposalTotals items={items} />

      {mode === "contractor" ? (
        <ContractorNotesAndSend bundle={bundle} locked={locked} onChanged={onChanged} />
      ) : (
        <NoteThread
          messages={messages}
          items={items}
          mode={editMode}
          proposalId={proposal.id}
          token={proposal.share_token}
          locked={locked}
          onChanged={onChanged}
        />
      )}

      {mode === "contractor" && !locked && !proposal.sent_at && (
        <>
          <SectionRule />
          <PhotoGrid file={house} mode={mode} onChanged={onChanged} />
          <SectionRule />
          <MissingFactsPreview file={house} mode={mode} onChanged={onChanged} />
        </>
      )}

      {mode === "homeowner" && (
        <div id="quote-agreement" className="scroll-mt-4 space-y-3 rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm tracking-wide text-muted-foreground uppercase">Agreement</p>
              <p className="text-sm text-muted-foreground">
                Accept this estimate to start work. The Property Record stays free for 30 days from this click, then continues at $2.99 a month ($25 a year) if you keep it.
              </p>
            </div>
            <p className="font-display text-2xl font-medium tabular-nums">{money(includedTotal)}</p>
          </div>
          <Button
            className="min-h-12 w-full"
            disabled={notesOpen}
            onClick={async () => {
              if (notesOpen) return;
              try {
                if (proposal.status !== "accepted" && proposal.status !== "completed") {
                  await acceptProposalPublic({ data: { token: proposal.share_token } });
                }
                void navigate({
                  to: "/p/$token/accepted",
                  params: { token: proposal.share_token },
                });
              } catch (err) {
                toast.error(err instanceof Error ? err.message : "Resolve the open notes first");
              }
            }}
          >
            {notesOpen ? "Notes still open" : "Accept proposal"}
          </Button>
        </div>
      )}

      {mode === "accepted" ? (
        <>
          <section className="grid gap-6 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
              <p className="text-sm tracking-wide text-muted-foreground uppercase">Homeowner</p>
              <p className="font-medium">{property.homeowner_name}</p>
              <p className="text-sm text-muted-foreground">Accepted the estimate. Work may begin.</p>
            </div>
            <div className="space-y-2 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
              <p className="text-sm tracking-wide text-muted-foreground uppercase">Contractor</p>
              <p className="font-medium">{company.name}</p>
              {(salesReps ?? []).map((rep) => (
                <p key={rep.email || rep.name} className="text-sm text-muted-foreground">
                  {rep.name}
                  {rep.email ? (
                    <>
                      {" · "}
                      <a className="underline underline-offset-4" href={`mailto:${rep.email}`}>
                        {rep.email}
                      </a>
                    </>
                  ) : null}
                </p>
              ))}
            </div>
          </section>
          <section className="space-y-3 rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
            <p className="text-sm tracking-wide text-muted-foreground uppercase">Payment</p>
            <p className="font-medium">{paymentTermLabel(company.payment_terms)}</p>
            <ul className="space-y-1 text-sm text-muted-foreground">
              {paymentSchedule(includedTotal, company.payment_terms).map((row) => (
                <li key={row.label} className="flex justify-between gap-3">
                  <span>{row.label}</span>
                  <span className="tabular-nums text-foreground">{money(row.amount)}</span>
                </li>
              ))}
            </ul>
            {payHref ? (
              <Button asChild className="min-h-12 w-full">
                <a href={payHref} target="_blank" rel="noreferrer">
                  Pay {company.name}
                </a>
              </Button>
            ) : (
              <p className="text-sm text-muted-foreground">
                Ask {company.name} how they take payment.
              </p>
            )}
          </section>
        </>
      ) : null}

      {mode === "homeowner" && company.terms ? (
        <section className="space-y-2">
          <h2 className="font-display text-xl font-medium">Terms</h2>
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-muted-foreground">
            {company.terms}
          </p>
        </section>
      ) : null}
    </article>
    </>
  );
}

function EstimateHero({ bundle }: { bundle: ProposalBundle }) {
  const p = bundle.property;
  // The live address map / Street View stays image #1. Uploaded photos follow as
  // #2, #3, ... A Featured photo the contractor picked leads the uploaded photos.
  const photos = estimateGalleryPhotos(bundle.house.photos, bundle.proposal.cover_photo_src);
  return (
    <LiveMapGallery
      address={p.address_line}
      city={p.city}
      state={p.state}
      zip={p.zip}
      photos={photos}
    />
  );
}

function ContractorMeta({
  bundle,
  onChanged,
}: {
  bundle: ProposalBundle;
  onChanged: () => void;
}) {
  const [title, setTitle] = useState(bundle.proposal.title);
  const [cover, setCover] = useState(bundle.proposal.cover_note ?? "");
  const [photo, setPhoto] = useState<string | null>(bundle.proposal.cover_photo_src ?? null);
  const [logo, setLogo] = useState<string | null>(bundle.proposal.logo_src ?? null);
  const logoChoices = shopLogoChoices(
    bundle.company.logo_src,
    parseTradeLogos(bundle.company.trade_logos),
  );
  const [pay, setPay] = useState(bundle.proposal.payment_link || bundle.company.payment_link || "");
  const [salesEmails, setSalesEmails] = useState(
    (bundle.salesReps ?? []).map((r) => r.email.trim().toLowerCase()).filter(Boolean).slice(0, 2),
  );
  const [drafting, setDrafting] = useState(false);
  const photos = uploadedPhotos(bundle.house.photos);
  const pickedIsMap = Boolean(photo && isSavedMapPhoto({ src: photo }));
  const team = useQuery({ queryKey: ["team"], queryFn: () => listTeam() });
  return (
    <div className="space-y-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
      <div className="space-y-1">
        <Label htmlFor="pt">Title</Label>
        <Input id="pt" value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="space-y-1">
        <Label htmlFor="pc">Cover note</Label>
        <Textarea id="pc" value={cover} onChange={(e) => setCover(e.target.value)} rows={4} />
      </div>
      <div className="space-y-2">
        <Label>Logo on this estimate</Label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setLogo(null)}
            className={cn(
              "h-7 rounded-md px-2 text-xs shadow-[var(--shadow-border)]",
              logo === null ? "bg-primary text-primary-foreground" : "bg-card",
            )}
          >
            Match the category
          </button>
          {logoChoices.map((choice) => (
            <button
              key={choice.src}
              type="button"
              onClick={() => setLogo(choice.src)}
              className={cn(
                "flex items-center gap-2 rounded-md bg-card px-2 py-1 shadow-[var(--shadow-border)]",
                logo === choice.src && "ring-2 ring-ring",
              )}
            >
              <img src={choice.src} alt="" className="h-8 w-auto max-w-16 object-contain" />
              <span className="text-xs">{choice.label}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-2">
        <Label>Featured photo</Label>
        <p className="text-sm text-muted-foreground">
          The live map stays first at the top of the estimate. A featured photo shows right after
          it, ahead of the other photos.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setPhoto(null)}
            className={cn(
              "h-7 rounded-md px-2 text-xs shadow-[var(--shadow-border)]",
              photo === null || pickedIsMap ? "bg-primary text-primary-foreground" : "bg-card",
            )}
          >
            Use the map
          </button>
          {photos.map((ph) => (
            <button
              key={ph.id}
              type="button"
              onClick={() => setPhoto(ph.src)}
              className={cn(
                "overflow-hidden rounded-md shadow-[var(--shadow-border)]",
                photo === ph.src && !pickedIsMap && "ring-2 ring-ring",
              )}
            >
              <img src={ph.src} alt="" className="size-14 object-cover" />
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="ppay">Payment link</Label>
        <Input
          id="ppay"
          type="url"
          inputMode="url"
          placeholder="https://pay.example.com/your-shop"
          value={pay}
          onChange={(e) => setPay(e.target.value)}
        />
      </div>
      <SalesSeatPicker members={team.data?.members ?? []} selected={salesEmails} onChange={setSalesEmails} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={async () => {
            await updateProposalMeta({
              data: {
                id: bundle.proposal.id,
                title,
                coverNote: cover,
                coverPhoto: photo,
                logoSrc: logo,
                paymentLink: pay,
                salesEmails,
              },
            });
            toast.success("Proposal updated");
            onChanged();
          }}
        >
          Save heading
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={drafting}
          onClick={async () => {
            setDrafting(true);
            try {
              const res = await draftCoverNote({
                data: {
                  templateName: title,
                  address: `${bundle.property.address_line}, ${bundle.property.city}`,
                  homeownerName: bundle.property.homeowner_name,
                },
              });
              if (!("text" in res) || !res.text) {
                toast.error("Could not draft a cover note");
                return;
              }
              setCover(res.text);
              toast.success("Cover note drafted — save it if you want to keep it");
            } finally {
              setDrafting(false);
            }
          }}
        >
          {drafting ? "Drafting…" : "Draft cover note"}
        </Button>
      </div>
    </div>
  );
}

function OptionGroups({
  items,
  mode,
  token,
  locked,
  onChanged,
}: {
  items: ProposalItem[];
  mode: "homeowner" | "contractor";
  token: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const groups = new Map<string, ProposalItem[]>();
  for (const item of items) {
    if (!item.option_id) continue;
    const list = groups.get(item.option_id) ?? [];
    list.push(item);
    groups.set(item.option_id, list);
  }
  if (groups.size === 0) return null;
  return (
    <div className="space-y-3">
      <h2 className="font-display text-xl font-medium">Optional work</h2>
      {[...groups.entries()].map(([id, rows]) => (
        <OptionGroup
          key={id}
          optionId={id}
          items={rows}
          mode={mode}
          token={token}
          locked={locked}
          onChanged={onChanged}
        />
      ))}
    </div>
  );
}

function OptionGroup({
  optionId,
  items,
  mode,
  token,
  locked,
  onChanged,
}: {
  optionId: string;
  items: ProposalItem[];
  mode: "homeowner" | "contractor";
  token: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const included = items.every((i) => i.included);
  const amount = items.filter((i) => i.included).reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  const full = items.reduce((sum, i) => sum + i.qty * i.unit_price, 0);
  async function toggle(on: boolean) {
    for (const item of items) {
      await reviseProposalPublic({ data: { token, itemId: item.id, included: on } });
    }
    onChanged();
  }
  return (
    <div className="rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 size-4"
            checked={included}
            disabled={locked || mode !== "homeowner"}
            onChange={(e) => void toggle(e.target.checked)}
          />
          <span>
            <span className="block font-medium">{optionLabel(optionId, items[0]?.name)}</span>
            <span className="block text-sm text-muted-foreground">
              {items.length} line{items.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              data-preview-ok
              className="mt-1 text-sm text-primary underline-offset-2 hover:underline"
              onClick={() => setOpen((v) => !v)}
            >
              {open ? "Hide details" : "See details"}
            </button>
          </span>
        </label>
        <p className="font-medium tabular-nums">{money(included ? amount : full)}</p>
      </div>
      {open && (
        <ul className="mt-4 space-y-3 border-l-2 border-border pl-4">
          {items.map((item) => (
            <ProposalLine
              key={item.id}
              item={item}
              mode={mode}
              token={token}
              proposalId={items[0]?.proposal_id ?? ""}
              locked={locked}
              hideInclude
              onChanged={onChanged}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function SoldHoldBar({
  proposalId,
  acceptedAt,
  scheduledOn,
  scheduledNote,
  onChanged,
}: {
  proposalId: string;
  acceptedAt: string | null;
  scheduledOn?: string | null;
  scheduledNote?: string | null;
  onChanged: () => void;
}) {
  const hold = scheduledOn?.slice(0, 10) || sundayOfWeek(acceptedAt || undefined);
  return (
    <div className="space-y-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
      <p className="text-sm text-muted-foreground">
        Sold work sits on the shop calendar. Updating the date requires a note and emails the
        customer an apology from the shop, with that note and a calendar appointment.
      </p>
      <SoldDateMover
        item={{ id: proposalId, scheduled_on: hold, scheduled_note: scheduledNote ?? null }}
        onSaved={onChanged}
      />
    </div>
  );
}

function SendEstimateBar({
  proposalId,
  email,
  alreadySent,
  onSent,
}: {
  proposalId: string;
  email: string;
  alreadySent: boolean;
  onSent: () => void;
}) {
  const send = useMutation({
    // Fresh attemptId per click: a deliberate re-send gets a new Idempotency-Key.
    mutationFn: () =>
      sendEstimateToHomeowner({
        data: { proposalId, resend: alreadySent, attemptId: crypto.randomUUID() },
      }),
    onSuccess: (result) => {
      toast.success(
        `Estimate ${result.resent ? "re-sent" : "emailed"} to ${result.emailed} and the office on this File`,
      );
      onSent();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not send"),
  });
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
      <p className="min-w-0 break-words text-sm text-muted-foreground">
        Send this estimate to {email || "the homeowner"} and the office on this File.
      </p>
      <Button
        type="button"
        className="w-full"
        disabled={send.isPending}
        onClick={() => send.mutate()}
      >
        {send.isPending ? "Sending…" : alreadySent ? "Re-send estimate" : "Send estimate"}
      </Button>
    </div>
  );
}

function ContractorNotesAndSend({
  bundle,
  locked,
  onChanged,
}: {
  bundle: ProposalBundle;
  locked: boolean;
  onChanged: () => void;
}) {
  const { proposal, items, messages, property } = bundle;
  const canSend = proposal.status !== "pending" && proposal.status !== "completed";
  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(14rem,20rem)] md:items-start">
        <NoteThread
          messages={messages}
          items={items}
          mode="contractor"
          proposalId={proposal.id}
          token={proposal.share_token}
          locked={locked}
          onChanged={onChanged}
        />
        {canSend ? (
          <SendEstimateBar
            proposalId={proposal.id}
            email={property.homeowner_email}
            alreadySent={proposal.status === "sent"}
            onSent={onChanged}
          />
        ) : null}
      </div>
      {proposal.sent_at ? null : <CustomerEmailPreview bundle={bundle} />}
    </div>
  );
}

function stamp(iso: string | null | undefined) {
  return iso ? shortDateTime(iso) : "—";
}

function DeliveryStep({
  label,
  at,
  done,
  warn = false,
}: {
  label: string;
  at: string | null | undefined;
  done: boolean;
  warn?: boolean;
}) {
  return (
    <li className="min-w-0">
      <p
        className={cn(
          "text-xs font-semibold tracking-wide uppercase",
          warn ? "text-warning" : done ? "text-foreground" : "text-muted-foreground",
        )}
      >
        {label}
      </p>
      <p className={cn("text-sm tabular-nums", done ? "text-foreground" : "text-muted-foreground")}>
        {done ? stamp(at) : "Not yet"}
      </p>
    </li>
  );
}

/** Plain text of what was sent: the saved email body, else the cover note. */
function sentEstimateText(bundle: ProposalBundle): string {
  const send = bundle.delivery?.lastSend;
  const body = send?.body_text?.trim();
  if (body) return body;
  if (send?.html?.trim()) {
    return send.html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  return bundle.proposal.cover_note ?? "";
}

function SentEstimateCard({ bundle }: { bundle: ProposalBundle }) {
  const delivery = bundle.delivery;
  const send = delivery?.lastSend;
  const sentAt = delivery?.sentAt ?? bundle.proposal.sent_at;
  const [copied, setCopied] = useState(false);
  if (!sentAt && !send) return null;
  const bounced = Boolean(delivery?.bouncedAt);
  const copyText = async () => {
    const text = sentEstimateText(bundle);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      toast.success("Estimate text copied");
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for browsers without clipboard access.
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      if (ok) {
        setCopied(true);
        toast.success("Estimate text copied");
        window.setTimeout(() => setCopied(false), 2000);
      } else {
        toast.error("Could not copy. Select the text and copy it manually.");
      }
    }
  };
  return (
    <section className="space-y-4 rounded-xl bg-card p-4 shadow-[var(--shadow-border)] sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm tracking-wide text-muted-foreground uppercase">What they received</p>
          <h2 className="font-display text-xl font-medium tracking-tight">
            {send ? "This exact version" : "Sent estimate"}
          </h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => void copyText()}>
            {copied ? "Copied" : "Copy text"}
          </Button>
          <StatusBadge status={bundle.proposal.status} />
        </div>
      </div>
      <ol className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <DeliveryStep label="Sent" at={sentAt} done={Boolean(sentAt)} />
        <DeliveryStep
          label={bounced ? "Bounced" : "Delivered"}
          at={bounced ? delivery?.bouncedAt : delivery?.deliveredAt}
          done={Boolean(delivery?.deliveredAt || bounced)}
          warn={bounced}
        />
        <DeliveryStep label="Opened email" at={delivery?.emailOpenedAt} done={Boolean(delivery?.emailOpenedAt)} />
        <DeliveryStep label="Opened estimate" at={delivery?.viewedAt} done={Boolean(delivery?.viewedAt)} />
        <DeliveryStep label="Responded" at={delivery?.respondedAt} done={Boolean(delivery?.respondedAt)} />
        <DeliveryStep label="Accepted" at={delivery?.acceptedAt ?? bundle.proposal.accepted_at} done={Boolean(delivery?.acceptedAt ?? bundle.proposal.accepted_at)} />
      </ol>
      {send ? (
        <>
          <p className="text-sm">
            <span className="text-muted-foreground">Subject · </span>
            {send.subject}
          </p>
          <div
            className="overflow-hidden rounded-lg bg-muted/60 p-4 text-sm [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-4"
            dangerouslySetInnerHTML={{ __html: send.html }}
          />
        </>
      ) : bundle.proposal.cover_note ? (
        <p className="whitespace-pre-wrap rounded-lg bg-muted/60 p-4 text-sm">{bundle.proposal.cover_note}</p>
      ) : null}
    </section>
  );
}

function CustomerEmailPreview({ bundle }: { bundle: ProposalBundle }) {
  const { proposal, items, property, company, salesReps } = bundle;
  const letter = estimateEmailCopy({
    name: property.homeowner_name,
    company: company.name,
    address: `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`,
    title: proposal.title,
    coverNote: proposal.cover_note,
    terms: company.terms,
    items,
    salesReps,
    proposalUrl: `https://planitservice.com/p/${proposal.share_token}`,
    inviteUrl: `https://planitservice.com/invite/${property.invite_token}`,
  });
  return (
    <section className="space-y-3 rounded-xl bg-muted/60 p-5 shadow-[var(--shadow-border)]">
      <div>
        <p className="text-sm tracking-wide text-muted-foreground uppercase">Customer email</p>
        <h2 className="font-display text-xl font-medium">Preview as it appears in email</h2>
        <p className="text-sm text-muted-foreground">
          Same letter the customer gets. They open the estimate from the link to accept.
        </p>
        <p className="mt-2 text-sm">
          <span className="text-muted-foreground">Subject · </span>
          {letter.subject}
        </p>
      </div>
      <div
        className="overflow-hidden rounded-lg bg-card p-4 text-sm shadow-[var(--shadow-border)] [&_a]:text-ink [&_a]:underline [&_a]:underline-offset-4"
        dangerouslySetInnerHTML={{ __html: letter.html }}
      />
    </section>
  );
}

function reviewTag(status?: string | null) {
  if (status === "change_review") return "Change Request in Review";
  if (status === "change_accepted") return "Change Request Accepted";
  return null;
}

function ProposalLine({
  item,
  mode,
  token,
  proposalId,
  locked,
  hideInclude = false,
  canEdit = false,
  onChanged,
}: {
  item: ProposalItem;
  mode: "homeowner" | "contractor";
  token: string;
  proposalId: string;
  locked: boolean;
  hideInclude?: boolean;
  canEdit?: boolean;
  onChanged: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const [note, setNote] = useState(item.homeowner_note ?? "");
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [description, setDescription] = useState(item.description ?? "");
  const showProduct = lineShowsInstalledProduct(item.name);
  const showQty = lineShowsQuantity(item.name);
  const [qty, setQty] = useState(String(item.qty));
  const [price, setPrice] = useState(String(item.unit_price));
  const line = item.qty * item.unit_price;
  const tag = reviewTag(item.review_status);

  async function saveNote() {
    await reviseProposalPublic({
      data: {
        token,
        itemId: item.id,
        homeownerNote: note,
        reviewStatus: "change_review",
      },
    });
    toast.success("Change request sent");
    setNoteOpen(false);
    onChanged();
  }

  async function saveEdit() {
    await upsertProposalItem({
      data: {
        proposalId,
        itemId: item.id,
        name,
        description,
        qty: Number(qty) || item.qty,
        unit: item.unit,
        unitPrice: Number(price) || item.unit_price,
        optional: item.optional,
        manufacturer: item.manufacturer ?? "",
        productName: item.product_name ?? "",
        color: item.color ?? "",
        warrantyYears: item.warranty_years,
        warrantyTerms: item.warranty_terms ?? "",
      },
    });
    toast.success("Line updated");
    setEditing(false);
    onChanged();
  }

  return (
    <li
      className={cn(
        "rounded-xl bg-card p-4 shadow-[var(--shadow-border)]",
        !item.included && "opacity-60",
        item.review_status === "change_review" && "bg-warning/15 ring-1 ring-warning",
      )}
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{item.name}</h3>
            {item.optional && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                Optional
              </span>
            )}
            {tag && (
              <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium">
                {tag}
              </span>
            )}
          </div>
          {item.description && <p className="text-sm text-muted-foreground">{item.description}</p>}
          {showQty ||
          (showProduct &&
            (item.manufacturer ||
              item.product_name ||
              item.color ||
              item.sku ||
              (mode === "contractor" && item.unit_cost != null))) ? (
            <p className="text-xs text-muted-foreground">
              {showQty ? `${item.qty} ${item.unit}` : ""}
              {showProduct && item.manufacturer ? `${showQty ? " · " : ""}${item.manufacturer}` : ""}
              {showProduct && item.product_name ? ` ${item.product_name}` : ""}
              {showProduct && item.color ? ` · ${item.color}` : ""}
              {showProduct && item.sku ? ` · ${item.sku}` : ""}
              {mode === "contractor" && showProduct && item.unit_cost != null
                ? ` · cost ${money(item.unit_cost)}`
                : ""}
            </p>
          ) : null}
          {showProduct && item.warranty_terms && (
            <p className="text-xs text-primary">
              Warranty
              {item.warranty_years ? ` · ${item.warranty_years} yr` : ""} — {item.warranty_terms}
            </p>
          )}
          {item.homeowner_note ? (
            <p className="text-sm">Note: {item.homeowner_note}</p>
          ) : null}
        </div>
        {mode === "contractor" ? (
          canEdit && !locked ? (
            <form
              className="flex items-end gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveEdit();
              }}
            >
              <div className="space-y-1">
                <Label htmlFor={`price-${item.id}`}>Price</Label>
                <Input
                  id={`price-${item.id}`}
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-28"
                />
              </div>
              <Button type="submit" size="sm">
                Save price
              </Button>
            </form>
          ) : (
            <p className="font-medium tabular-nums">{money(line)}</p>
          )
        ) : null}
      </div>

      {mode === "homeowner" && !locked && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          {item.optional && !hideInclude && (
            <label className="flex h-7 items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={item.included}
                onChange={async (e) => {
                  await reviseProposalPublic({
                    data: { token, itemId: item.id, included: e.target.checked },
                  });
                  onChanged();
                }}
              />
              Include this line
            </label>
          )}
          {noteOpen ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                value={note}
                placeholder="What should change on this line"
                onChange={(e) => setNote(e.target.value)}
              />
              <Button type="button" variant="outline" onClick={() => void saveNote()}>
                Save note
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" onClick={() => setNoteOpen(true)}>
              Add Note
            </Button>
          )}
        </div>
      )}

      {mode === "contractor" && !locked && (canEdit || item.review_status === "change_review") && (
        <div className="mt-3 space-y-3 border-t border-border pt-3">
          {editing ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <Input value={name} onChange={(e) => setName(e.target.value)} />
              <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              <Input value={qty} onChange={(e) => setQty(e.target.value)} />
              <Input value={price} onChange={(e) => setPrice(e.target.value)} />
              <Button type="button" onClick={() => void saveEdit()}>
                Save line
              </Button>
            </div>
          ) : (
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              Edit line
            </Button>
          )}
        </div>
      )}
    </li>
  );
}

function AddLine({ proposalId, onChanged }: { proposalId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [price, setPrice] = useState("0");
  const [qty, setQty] = useState("1");
  const [unit, setUnit] = useState("ls");
  const add = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Name the line");
      await upsertProposalItem({
        data: {
          proposalId,
          name,
          description: "",
          qty: Number(qty) || 1,
          unit,
          unitPrice: Number(price) || 0,
          optional: false,
          manufacturer: "",
          productName: "",
          color: "",
          warrantyYears: null,
          warrantyTerms: "",
        },
      });
    },
    onSuccess: () => {
      setName("");
      setPrice("0");
      setOpen(false);
      toast.success("Line added");
      onChanged();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not add"),
  });
  if (!open) {
    return (
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>
        Add a line
      </Button>
    );
  }
  return (
    <div className="grid gap-3 rounded-xl bg-card p-4 shadow-[var(--shadow-border)] sm:grid-cols-4">
      <Input placeholder="Line name" value={name} onChange={(e) => setName(e.target.value)} />
      <Input placeholder="Qty" value={qty} onChange={(e) => setQty(e.target.value)} />
      <Input placeholder="Unit" value={unit} onChange={(e) => setUnit(e.target.value)} />
      <Input placeholder="Unit price" value={price} onChange={(e) => setPrice(e.target.value)} />
      <div className="sm:col-span-4 flex gap-2">
        <Button type="button" onClick={() => add.mutate()} disabled={add.isPending}>
          Add
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function NoteThread({
  messages,
  items,
  mode,
  proposalId,
  token,
  locked,
  onChanged,
}: {
  messages: ProposalMessage[];
  items: ProposalItem[];
  mode: "homeowner" | "contractor";
  proposalId: string;
  token: string;
  locked: boolean;
  onChanged: () => void;
}) {
  const lineNotes = items
    .filter((item) => item.homeowner_note?.trim())
    .map((item) => ({
      id: `line-${item.id}`,
      who: "Customer",
      body: `${item.name}: ${item.homeowner_note}`,
      open: item.review_status === "change_review",
    }));
  const thread = [
    ...messages.map((message) => ({
      id: message.id,
      who: message.author_role === "homeowner" ? message.author_name || "Customer" : message.author_name || "Shop",
      body: message.body,
      open: false,
    })),
    ...lineNotes,
  ];
  if (thread.length === 0 && locked) return null;
  return (
    <section className="space-y-3 rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
      <h2 className="font-display text-xl font-medium">Notes</h2>
      {thread.length === 0 ? (
        <p className="text-sm text-muted-foreground">No notes yet.</p>
      ) : (
        <ol className="space-y-3">
          {thread.map((note) => (
            <li key={note.id} className={cn("space-y-1", note.open && "rounded-lg bg-warning/15 px-3 py-2")}>
              <p className="text-xs tracking-wide text-muted-foreground uppercase">{note.who}</p>
              <p className="whitespace-pre-wrap text-sm">{note.body}</p>
            </li>
          ))}
        </ol>
      )}
      {!locked ? (
        <MessageForm mode={mode} proposalId={proposalId} token={token} onChanged={onChanged} />
      ) : null}
    </section>
  );
}

function MessageForm({
  mode,
  proposalId,
  token,
  onChanged,
}: {
  mode: "homeowner" | "contractor";
  proposalId: string;
  token: string;
  onChanged: () => void;
}) {
  const [body, setBody] = useState("");
  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          if (mode === "homeowner") {
            await addHomeownerMessage({ data: { token, body } });
          } else {
            await addContractorMessage({ data: { proposalId, body } });
          }
          setBody("");
          toast.success("Note sent");
          onChanged();
        } catch (err) {
          toast.error(err instanceof Error ? err.message : "Could not send");
        }
      }}
    >
      <Label htmlFor="msg">{mode === "homeowner" ? "Ask for a change" : "Add a revision note"}</Label>
      <Textarea
        id="msg"
        value={body}
        onChange={(e) => setBody(e.target.value)}
        placeholder={
          mode === "homeowner"
            ? "What should change before you accept."
            : "What you changed, and why."
        }
        rows={3}
      />
      <Button type="submit">
        {mode === "homeowner" ? "Send to the shop" : "Send to the customer"}
      </Button>
    </form>
  );
}
