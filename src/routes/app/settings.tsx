import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { TradeSelectDialog } from "@/components/trade-select-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { compressImage } from "@/lib/housefile/image";
import { depositPercent, isHttpsPaymentLink, paymentTermLabel } from "@/lib/housefile/payment";
import { SEAT_MONTHLY, SHOP_MONTHLY, dollars } from "@/lib/housefile/pricing";
import { parseTradeLogos, parseTradeTokens, shopLogoChoices, workTypesFor, type WorkType } from "@/lib/housefile/quote";
import {
  addTeamMember,
  getDashboard,
  listTeam,
  removeTeamMember,
  resendTeamInvite,
  updateCompany,
  updateTeamMemberEmail,
} from "@/lib/housefile/server";
import { shopSeatKind } from "@/lib/housefile/stripe";
import { confirmShopSeatCheckout, startBillingPortal, startCheckout } from "@/lib/housefile/stripe-billing";
import { cn } from "@/lib/utils";

const searchSchema = z.object({
  session_id: z.string().optional(),
});

export const Route = createFileRoute("/app/settings")({
  validateSearch: (s) => searchSchema.parse(s),
  component: SettingsPage,
});

function SettingsPage() {
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => getDashboard() });
  const [name, setName] = useState("");
  const [trade, setTrade] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [logo, setLogo] = useState<string | null>(null);
  const [tradeLogos, setTradeLogos] = useState<Record<string, string>>({});
  const [agreement, setAgreement] = useState("");
  const [terms, setTerms] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("0");
  const [paymentLink, setPaymentLink] = useState("");
  const [paintPaymentLink, setPaintPaymentLink] = useState("");
  const [pickingTrades, setPickingTrades] = useState(false);

  useEffect(() => {
    if (!q.data) return;
    setName(q.data.company.name);
    setTrade(q.data.company.trade);
    setPhone(q.data.company.phone ?? "");
    setEmail(q.data.company.email ?? "");
    setLogo(q.data.company.logo_src ?? null);
    setTradeLogos(parseTradeLogos(q.data.company.trade_logos));
    setAgreement(q.data.company.agreement ?? "");
    setTerms(q.data.company.terms ?? "");
    setPaymentTerms(String(depositPercent(q.data.company.payment_terms)));
    setPaymentLink(q.data.company.payment_link ?? "");
    setPaintPaymentLink(q.data.company.paint_payment_link ?? "");
  }, [q.data]);

  const save = useMutation({
    mutationFn: () =>
      updateCompany({
        data: {
          name,
          trade,
          phone,
          email,
          logo_src: logo,
          trade_logos: tradeLogos,
          agreement,
          terms,
          payment_terms: paymentTerms,
          payment_link: paymentLink,
          paint_payment_link: paintPaymentLink,
        },
      }),
    onSuccess: async (company) => {
      toast.success("Shop updated");
      queryClient.setQueryData(["dashboard"], (prev: { company: typeof company } | undefined) =>
        prev ? { ...prev, company } : prev,
      );
      await q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save"),
  });
  const saveLogo = useMutation({
    mutationFn: (next: string) => {
      const company = q.data?.company;
      if (!company) throw new Error("Shop not loaded");
      return updateCompany({
        data: {
          name: name.trim() || company.name,
          trade: company.trade,
          phone: company.phone ?? "",
          email: company.email ?? "",
          logo_src: next,
        },
      });
    },
    onSuccess: () => {
      toast.success("Shop logo saved");
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save logo"),
  });
  const saveLogos = useMutation({
    mutationFn: (next: Record<string, string>) => {
      const company = q.data?.company;
      if (!company) throw new Error("Shop not loaded");
      return updateCompany({
        data: {
          name: company.name,
          trade: company.trade,
          phone: company.phone ?? "",
          email: company.email ?? "",
          trade_logos: next,
        },
      });
    },
    onSuccess: () => {
      toast.success("Estimate logo saved");
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save logo"),
  });
  const saveTrades = useMutation({
    mutationFn: (ids: string[]) => {
      const company = q.data?.company;
      if (!company) throw new Error("Shop not loaded");
      return updateCompany({
        data: {
          name: company.name,
          trade: company.trade,
          phone: company.phone ?? "",
          email: company.email ?? "",
          trades: ids.join(","),
        },
      });
    },
    onSuccess: () => {
      toast.success("Services updated");
      setPickingTrades(false);
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not save services"),
  });

  if (q.isLoading) return <Skeleton className="h-40 w-full" />;
  if (q.error || !q.data) return <p className="text-destructive">Could not load the shop.</p>;
  const company = q.data.company;
  const owner = q.data.role === "owner";
  const trades = workTypesFor(company.trades);
  const tradeIds = parseTradeTokens(company.trades);
  const publicUrl = company.slug ? `https://planitservice.com/s/${company.slug}` : "";
  const licenseLabel = owner ? "Shop owner" : "Sales seat";

  return (
    <div className="space-y-2">
      <div>
        <h1 className="font-display text-2xl font-medium tracking-tight">
          {owner ? "Shop settings" : "License"}
        </h1>
        <p className="text-muted-foreground">
          {owner
            ? "Your license, services, and the shop the team quotes from."
            : "Your sales seat on this shop. Materials and quotes you edit stay on your page."}
        </p>
      </div>
      <section className="space-y-2 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
        <p className="text-xs tracking-wide text-muted-foreground uppercase">License</p>
        <p className="font-display text-lg font-medium">{licenseLabel}</p>
        <p className="text-sm text-muted-foreground">
          {company.name}
          {trades.length
            ? ` · ${trades.length} ${trades.length === 1 ? "category" : "categories"} · $${dollars(trades.length * SHOP_MONTHLY)}/month`
            : " · no categories yet"}
          {owner ? ` · extra seats ${dollars(SEAT_MONTHLY)}/month each` : ""}.
        </p>
        {!owner ? (
          <p className="text-sm text-muted-foreground">
            Shop billing, team, and company details stay with the owner.
          </p>
        ) : null}
      </section>
      {owner ? (
      <>
      <section className="space-y-2">
        <div>
          <h2 className="font-display text-lg font-medium">Services Offered</h2>
          <p className="text-sm text-muted-foreground">
            ${dollars(SHOP_MONTHLY)}/month per category. These are the only trades this shop quotes,
            and the only Request Estimates you receive. Add a category, then give it a logo for
            estimates in that trade.
          </p>
        </div>
        {trades.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No categories yet. Add the work you want to offer — you will not see Request Estimates
            until you pick at least one.
          </p>
        ) : null}
        <ul className="flex flex-wrap gap-2">
          {trades.map((work) => (
            <li key={work.id}>
              <button
                type="button"
                onClick={() => setPickingTrades(true)}
                className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-xs"
              >
                {work.name}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              onClick={() => setPickingTrades(true)}
              className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2 text-xs"
            >
              +Add
            </button>
          </li>
        </ul>
        {trades.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            {trades.length} {trades.length === 1 ? "category" : "categories"} · $
            {dollars(trades.length * SHOP_MONTHLY)} / month
          </p>
        ) : null}
      </section>
      <section className="space-y-2">
        <div>
          <h2 className="font-display text-lg font-medium">Company name</h2>
          <p className="text-sm text-muted-foreground">
            The name on the shop, estimates, and the public page.
          </p>
        </div>
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <div className="min-w-[16rem] flex-1 space-y-0.5">
            <Label htmlFor="company-name">Change company name</Label>
            <Input
              id="company-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="organization"
            />
          </div>
          <Button type="submit" disabled={save.isPending || !name.trim()}>
            {save.isPending ? "Saving…" : "Save name"}
          </Button>
        </form>
        <div className="space-y-2">
          <p className="text-sm font-medium">Shop front logo</p>
          <p className="text-sm text-muted-foreground">
            This is the logo on the public shop page. Pick one you have already loaded, or upload another.
          </p>
          <div className="flex flex-wrap gap-2">
            {shopLogoChoices(logo, tradeLogos).map((choice) => (
              <button
                key={choice.src}
                type="button"
                onClick={() => {
                  setLogo(choice.src);
                  saveLogo.mutate(choice.src);
                }}
                className={cn(
                  "flex items-center gap-2 rounded-md bg-card px-2 py-1 shadow-[var(--shadow-border)]",
                  logo === choice.src && "ring-2 ring-ring",
                )}
              >
                <img src={choice.src} alt="" className="h-10 w-auto max-w-20 object-contain" />
                <span className="text-xs">{choice.label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {logo ? (
            <img src={logo} alt="" className="h-14 w-auto max-w-[12rem] object-contain sm:h-16" />
          ) : (
            <span className="text-sm text-muted-foreground">No shop logo yet.</span>
          )}
          <label className="inline-flex h-7 cursor-pointer items-center rounded-md bg-card px-2 text-xs shadow-[var(--shadow-border)]">
            {logo ? "Change logo" : "Upload logo"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                void compressImage(file, 600)
                  .then((data) => {
                    setLogo(data);
                    saveLogo.mutate(data);
                  })
                  .catch((err) => toast.error(err instanceof Error ? err.message : "Could not read logo"));
              }}
            />
          </label>
        </div>
      </section>
      {trades.length > 0 ? (
        <ServiceLogos
          trades={trades}
          logos={tradeLogos}
          shopLogo={logo}
          onChange={(next) => {
            setTradeLogos(next);
            saveLogos.mutate(next);
          }}
        />
      ) : null}
      <TradeSelectDialog
        open={pickingTrades}
        selected={tradeIds}
        onClose={() => setPickingTrades(false)}
        onSave={(ids) => saveTrades.mutate(ids)}
        busy={saveTrades.isPending}
      />
      {publicUrl ? (
        <section className="space-y-2">
          <div>
            <h2 className="font-display text-lg font-medium">Public page</h2>
            <p className="break-all text-sm text-muted-foreground">
              <a className="underline underline-offset-4" href={`/s/${company.slug}`} target="_blank" rel="noreferrer">
                {publicUrl}
              </a>
            </p>
            <p className="text-sm text-muted-foreground">
              Saving a corrected name updates this link. The old spelling still opens the shop.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <a href={`/s/${company.slug}`} target="_blank" rel="noreferrer">
                View public shop
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/s/${company.slug}/book`} target="_blank" rel="noreferrer">
                Schedule Today
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href={`/s/${company.slug}/project`} target="_blank" rel="noreferrer">
                Request an estimate
              </a>
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                void navigator.clipboard.writeText(publicUrl).then(
                  () => toast.success("Public URL copied"),
                  () => toast.error("Could not copy the URL"),
                );
              }}
            >
              Copy URL
            </Button>
          </div>
        </section>
      ) : null}
      <form
        className="space-y-1.5 border-t border-border pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <div className="space-y-0.5">
          <Label htmlFor="cn">Company</Label>
          <Input
            id="cn"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="organization"
          />
          <p className="text-sm text-muted-foreground">
            Same as Change company name above. Saving either field updates the shop name.
          </p>
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="tr">Trade</Label>
          <Input id="tr" value={trade} onChange={(e) => setTrade(e.target.value)} placeholder="paint, roofing, general" />
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="ph">Phone</Label>
          <Input id="ph" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="em">Email</Label>
          <Input id="em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label>Logo</Label>
          {logo ? (
            <img src={logo} alt="" className="h-14 w-auto max-w-[12rem] object-contain sm:h-16" />
          ) : null}
          <label className="inline-flex h-7 cursor-pointer items-center rounded-md bg-card px-2 text-xs shadow-[var(--shadow-border)]">
            {logo ? "Change logo" : "Upload logo"}
            <input
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                void compressImage(file, 600)
                  .then(setLogo)
                  .catch((err) => toast.error(err instanceof Error ? err.message : "Could not read logo"));
              }}
            />
          </label>
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="ag">Estimate language</Label>
          <Textarea id="ag" rows={4} value={agreement} onChange={(e) => setAgreement(e.target.value)} />
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="tm">Terms and conditions</Label>
          <Textarea id="tm" rows={5} value={terms} onChange={(e) => setTerms(e.target.value)} />
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="pay-terms">Due now (%)</Label>
          <Input
            id="pay-terms"
            inputMode="decimal"
            value={paymentTerms}
            onChange={(e) => setPaymentTerms(e.target.value)}
            placeholder="50"
          />
          <p className="text-sm text-muted-foreground">
            {paymentTermLabel(paymentTerms)}. This goes on the accepted estimate and the payment page.
          </p>
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="pay">Payment link 1</Label>
          <Input
            id="pay"
            inputMode="url"
            placeholder="https://pay.example.com/your-shop"
            value={paymentLink}
            onChange={(e) => setPaymentLink(e.target.value)}
          />
          <PayLinkHint value={paymentLink} saved={q.data?.company.payment_link} />
          <p className="text-sm text-muted-foreground">
            Used on gutter estimates, and on every other service when payment link 2 is empty.
          </p>
        </div>
        <div className="space-y-0.5">
          <Label htmlFor="paint-pay">Payment link 2</Label>
          <Input
            id="paint-pay"
            inputMode="url"
            placeholder="https://pay.example.com/your-shop"
            value={paintPaymentLink}
            onChange={(e) => setPaintPaymentLink(e.target.value)}
          />
          <PayLinkHint value={paintPaymentLink} saved={q.data?.company.paint_payment_link} />
          <p className="text-sm text-muted-foreground">
            Used for every service except gutters. Invoices show one &ldquo;Pay online&rdquo; button; payments go directly
            to you and PlanitService does not process or hold them.
          </p>
        </div>
        <Button type="submit" disabled={save.isPending}>
          Save
        </Button>
      </form>
      </>
      ) : null}
      {owner ? (
      <section className="space-y-2 border-t border-border pt-4">
        <div>
          <h2 className="font-display text-lg font-medium tracking-tight">Materials</h2>
          <p className="text-sm text-muted-foreground">
            Materials this shop sells. Add a product, set cost and sell. Quotes pick from here.
          </p>
        </div>
        <Button asChild variant="outline">
          <Link to="/app/book">Open materials</Link>
        </Button>
      </section>
      ) : null}
      {owner ? <TeamSection /> : null}
      {owner ? <BillingSection /> : null}
    </div>
  );
}

function ServiceLogos({
  trades,
  logos,
  shopLogo,
  onChange,
}: {
  trades: WorkType[];
  logos: Record<string, string>;
  shopLogo: string | null;
  onChange: (next: Record<string, string>) => void;
}) {
  return (
    <section className="space-y-2">
      <div>
        <h2 className="font-display text-lg font-medium">Estimate logos</h2>
        <p className="text-sm text-muted-foreground">
          Each ${dollars(SHOP_MONTHLY)} category can have its own logo on estimates for that work.
          If a category has no logo, the shop logo is used.
        </p>
      </div>
      <ul className="divide-y divide-border rounded-xl bg-card shadow-[var(--shadow-border)]">
        {trades.map((work) => {
          const src = logos[work.id] || shopLogo;
          return (
            <li key={work.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              {src ? (
                <img src={src} alt="" className="h-14 w-auto max-w-[12rem] shrink-0 object-contain sm:h-16" />
              ) : (
                <span className="grid h-14 w-14 shrink-0 place-items-center rounded-md bg-muted text-sm font-medium text-muted-foreground sm:h-16 sm:w-16">
                  {work.name.slice(0, 1)}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-medium">{work.name}</p>
                <p className="text-xs text-muted-foreground">
                  {logos[work.id] ? "Used on estimates in this category" : "Using shop logo until you add one"}
                </p>
              </div>
              <label className="inline-flex h-7 cursor-pointer items-center rounded-md border border-border bg-background px-2 text-xs">
                {logos[work.id] ? "Change logo" : "Add logo"}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    void compressImage(file, 600)
                      .then((data) => onChange({ ...logos, [work.id]: data }))
                      .catch((err) =>
                        toast.error(err instanceof Error ? err.message : "Could not read logo"),
                      );
                  }}
                />
              </label>
              {logos[work.id] ? (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    const next = { ...logos };
                    delete next[work.id];
                    onChange(next);
                  }}
                >
                  Remove
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function seatAssignedCopy(assigned: number, paid: number) {
  const seatWord = paid === 1 ? "seat" : "seats";
  const open = Math.max(0, paid - assigned);
  if (paid === 0) return "0 of 0 seats assigned. Buy a sales seat to invite someone.";
  if (open === 0) return `${assigned} of ${paid} ${seatWord} assigned. None open.`;
  return `${assigned} of ${paid} ${seatWord} assigned. ${open} open.`;
}

function BillingSection() {
  const team = useQuery({ queryKey: ["team"], queryFn: () => listTeam() });
  const portal = useMutation({
    mutationFn: () => startBillingPortal({ data: { returnPath: "/app/settings" } }),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not open billing"),
  });
  const assigned = team.data?.salesCount ?? 0;
  const paid = team.data?.seatCap ?? 0;

  return (
    <section className="space-y-2 border-t border-border pt-4">
      <div>
        <h2 className="font-display text-lg font-medium tracking-tight">Billing</h2>
        <p className="text-sm text-muted-foreground">
          ${dollars(SHOP_MONTHLY)}/month per category you offer, plus ${dollars(SEAT_MONTHLY)}/month
          per sales seat. Adding or removing a category updates the subscription. Cancel anytime —
          access continues through the paid period.
        </p>
        <p className="text-sm font-medium">{seatAssignedCopy(assigned, paid)}</p>
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={portal.isPending}
        onClick={() => portal.mutate()}
      >
        {portal.isPending ? "Opening…" : "Open Stripe billing"}
      </Button>
    </section>
  );
}

function TeamSection() {
  const search = Route.useSearch();
  const sessionId = search.session_id;
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["team"], queryFn: () => listTeam() });
  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"sales" | "owner">("sales");
  const [needSeat, setNeedSeat] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editEmail, setEditEmail] = useState("");

  useEffect(() => {
    if (!sessionId) return;
    let cancelled = false;
    void confirmShopSeatCheckout({ data: sessionId })
      .then(async (res) => {
        if (cancelled) return;
        if (!res.ok) {
          toast.error("Checkout did not finish. Try adding the seat again.");
          return;
        }
        await queryClient.invalidateQueries({ queryKey: ["team"] });
        setNeedSeat(false);
        toast.success("Sales seat added. You can invite them now.");
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        toast.error(err instanceof Error ? err.message : "Could not confirm checkout.");
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, queryClient]);

  const add = useMutation({
    mutationFn: () => addTeamMember({ data: { email, role: inviteRole } }),
    onSuccess: (res) => {
      if (res.needSeat) {
        setNeedSeat(true);
        return;
      }
      const who = email.trim().toLowerCase();
      toast.success(
        res.upgraded
          ? `${who} is now a Co-Owner with full access.`
          : res.already
            ? res.memberRole === "owner"
              ? "They are already an owner on this shop."
              : "They already have a seat"
            : res.memberRole === "owner"
              ? res.emailed
                ? "Co-Owner invite sent. They get full access when they sign in."
                : "Co-Owner added. They get full access when they sign in with that email."
              : res.emailed
                ? "Welcome email sent. They can log in from that email."
                : "They can sign in with that email",
      );
      setEmail("");
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not add"),
  });
  const resend = useMutation({
    mutationFn: (memberId: string) => resendTeamInvite({ data: { memberId } }),
    onSuccess: () => toast.success("Invite sent. They can create a password from that email."),
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not send invite"),
  });
  const changeEmail = useMutation({
    mutationFn: () =>
      updateTeamMemberEmail({ data: { memberId: editingId ?? "", email: editEmail } }),
    onSuccess: (res) => {
      toast.success(
        res.unchanged
          ? res.emailed
            ? "Invite sent to the same email."
            : "Email is already that address."
          : res.emailed
            ? "Email updated and invite sent."
            : "Email updated. The invite did not send — use Resend.",
      );
      setEditingId(null);
      setEditEmail("");
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not change email"),
  });
  const remove = useMutation({
    mutationFn: (memberId: string) => removeTeamMember({ data: { memberId } }),
    onSuccess: (res) => {
      toast.success(
        res.memberRole === "owner"
          ? "Co-Owner removed from this shop."
          : "Seat is free. You can invite someone else.",
      );
      setEditingId(null);
      setNeedSeat(false);
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not remove"),
  });
  const promote = useMutation({
    mutationFn: (memberEmail: string) =>
      addTeamMember({ data: { email: memberEmail, role: "owner" } }),
    onSuccess: (res, memberEmail) => {
      toast.success(
        res.upgraded
          ? `${memberEmail} is now a Co-Owner with full access.${res.emailed ? " Invite sent." : ""}`
          : "They are already an owner on this shop.",
      );
      void q.refetch();
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not make Co-Owner"),
  });
  const extra = useMutation({
    mutationFn: () =>
      startCheckout({
        data: {
          kind: shopSeatKind("monthly"),
          quantity: 1,
          successPath: "/app/settings",
          cancelPath: "/app/settings",
        },
      }),
    onSuccess: ({ url }) => {
      window.location.href = url;
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not start checkout"),
  });
  if (q.isLoading) return <Skeleton className="h-24 w-full" />;
  const owner = q.data?.role === "owner";
  const members = q.data?.members ?? [];
  const cap = q.data?.seatCap ?? 0;
  const salesCount = q.data?.salesCount ?? members.filter((m) => m.role === "sales").length;
  const openSeats = Math.max(0, cap - salesCount);
  const outOfSeats = needSeat || (owner && openSeats === 0);
  return (
    <section className="space-y-2 border-t border-border pt-4">
      <div>
        <h2 className="font-display text-lg font-medium tracking-tight">Team</h2>
        <p className="text-sm font-medium">{seatAssignedCopy(salesCount, cap)}</p>
        <p className="text-sm text-muted-foreground">
          ${dollars(SEAT_MONTHLY)}/month per sales seat. Each salesperson gets a copy of the
          contractor page — their sub-categories, line items, and invoices stay on their page and do
          not change yours. Invite, resend the welcome email, change their email, or free the seat
          for someone else.
        </p>
      </div>
      <ul className="divide-y divide-border rounded-xl bg-card shadow-[var(--shadow-border)]">
        {members.map((m) => {
          const sales = m.role === "sales";
          const pending = sales && !m.user_id;
          const editing = editingId === m.id;
          const viewerUserId = q.data?.viewerUserId;
          const viewerEmail = q.data?.viewerEmail ?? "";
          const isSelf =
            (m.user_id != null && m.user_id === viewerUserId) ||
            (viewerEmail !== "" && m.email.trim().toLowerCase() === viewerEmail);
          const isPrimaryOwner =
            m.role === "owner" &&
            (m.id.startsWith("owner-") ||
              (m.user_id != null && m.user_id === q.data?.primaryOwnerUserId));
          const coOwner = m.role === "owner" && !isPrimaryOwner;
          const pendingOwner = coOwner && !m.user_id;
          const roleLabel = isPrimaryOwner
            ? isSelf
              ? "Owner (you)"
              : "Owner"
            : coOwner
              ? pendingOwner
                ? "Owner · invite not claimed"
                : isSelf
                  ? "Owner (you) · full access"
                  : "Owner · full access"
              : pending
                ? "Sales · invite not claimed"
                : "Sales";
          return (
            <li key={m.id} className="space-y-2 px-4 py-2 text-sm">
              <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
                <div>
                  <p>{m.email}</p>
                  <p className="text-muted-foreground">{roleLabel}</p>
                </div>
                {owner && sales ? (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={resend.isPending}
                      onClick={() => resend.mutate(m.id)}
                    >
                      {resend.isPending && resend.variables === m.id ? "Sending…" : "Resend invite"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingId(editing ? null : m.id);
                        setEditEmail(m.email);
                      }}
                    >
                      {editing ? "Cancel" : "Change email"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={promote.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Make ${m.email} a Co-Owner? They will get full access to Settings, Price Book, Leads, Campaigns, Team, Jobs, and Proposals, and their sales seat becomes free.`,
                          )
                        ) {
                          promote.mutate(m.email);
                        }
                      }}
                    >
                      {promote.isPending && promote.variables === m.email
                        ? "Updating…"
                        : "Make Co-Owner"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove ${m.email} from this shop? The paid seat stays. You can invite someone else.`,
                          )
                        ) {
                          remove.mutate(m.id);
                        }
                      }}
                    >
                      {remove.isPending && remove.variables === m.id ? "Removing…" : "Free seat"}
                    </Button>
                  </div>
                ) : owner && coOwner && !isSelf ? (
                  <div className="flex flex-wrap gap-1">
                    {pendingOwner ? (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={resend.isPending}
                        onClick={() => resend.mutate(m.id)}
                      >
                        {resend.isPending && resend.variables === m.id
                          ? "Sending…"
                          : "Resend invite"}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      disabled={remove.isPending}
                      onClick={() => {
                        if (
                          window.confirm(
                            `Remove ${m.email} as a Co-Owner of this shop? They will lose access.`,
                          )
                        ) {
                          remove.mutate(m.id);
                        }
                      }}
                    >
                      {remove.isPending && remove.variables === m.id ? "Removing…" : "Remove"}
                    </Button>
                  </div>
                ) : null}
              </div>
              {owner && sales && editing ? (
                <form
                  className="flex flex-col gap-2 sm:flex-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    changeEmail.mutate();
                  }}
                >
                  <Input
                    type="email"
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    required
                  />
                  <Button type="submit" disabled={changeEmail.isPending || !editEmail.trim()}>
                    {changeEmail.isPending ? "Saving…" : "Save and invite"}
                  </Button>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
      {owner ? (
        <div className="space-y-2">
          <fieldset className="space-y-1">
            <legend className="text-sm font-medium">Role</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Invite role">
              {(
                [
                  ["sales", "Sales"],
                  ["owner", "Owner (full access)"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={cn(
                    "flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm",
                    inviteRole === value
                      ? "border-primary bg-card font-medium"
                      : "border-border text-muted-foreground",
                  )}
                >
                  <input
                    type="radio"
                    name="team-invite-role"
                    value={value}
                    checked={inviteRole === value}
                    onChange={() => setInviteRole(value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-sm text-muted-foreground">
              {inviteRole === "owner"
                ? "Owner: full access to Settings, Price Book, Leads, Campaigns, Team, Jobs, and Proposals. Does not use a paid sales seat."
                : "Sales: quotes and jobs only, on their own contractor page. Uses a paid sales seat."}
            </p>
          </fieldset>
          {inviteRole === "sales" && outOfSeats ? (
            <div className="space-y-2 rounded-xl bg-card p-4 shadow-[var(--shadow-border)]">
              <p className="font-medium">{seatAssignedCopy(salesCount, cap)}</p>
              <p className="text-sm text-muted-foreground">
                Pay ${dollars(SEAT_MONTHLY)}/month for one more seat, then add their email. Card
                details stay on Stripe. Free a seat above to reuse one you already pay for. You can
                still invite an Owner (full access) without buying a seat.
              </p>
              <Button type="button" disabled={extra.isPending} onClick={() => extra.mutate()}>
                {extra.isPending ? "Opening…" : `Add a $${dollars(SEAT_MONTHLY)} sales seat`}
              </Button>
            </div>
          ) : (
            <form
              className="flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => {
                e.preventDefault();
                add.mutate();
              }}
            >
              <Input
                type="email"
                placeholder={
                  inviteRole === "owner" ? "co-owner@theshop.com" : "salesperson@theshop.com"
                }
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Button type="submit" disabled={add.isPending || !email.trim()}>
                {add.isPending
                  ? "Adding…"
                  : inviteRole === "owner"
                    ? "Invite Co-Owner"
                    : "Add salesperson"}
              </Button>
            </form>
          )}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Client hint for AC 6.3: a new or edited link must be https. The link already
 * saved is not an edit, so an older http link shows no warning (grandfathered).
 * The server enforces the same rule on save.
 */
function PayLinkHint({ value, saved }: { value: string; saved: string | null | undefined }) {
  const raw = value.trim();
  if (!raw || raw === (saved ?? "").trim() || isHttpsPaymentLink(raw)) return null;
  return <p className="text-sm text-destructive">Use an https:// link</p>;
}
