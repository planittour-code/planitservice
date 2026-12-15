import { useMutation, useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";
import { AddressClaimNote } from "@/components/address-claim-note";
import { ShopCallLink } from "@/components/shop-call-link";
import { TakeoffFields } from "@/components/takeoff-fields";
import { PublicHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { getPublicShop, startPublicProject } from "@/lib/housefile/server";
import { useAddressClaimed } from "@/lib/housefile/use-address-claim";
import { defaultWorkId, MAX_NOTE, validateLeadContact } from "@/lib/housefile/estimate-form";
import { workFromId, workTypesFor } from "@/lib/housefile/quote";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/s/$slug/project")({
  head: ({ params }) =>
    pageHead({
      title: "Request an estimate",
      description:
        "Pick the work, answer the measurements, and send the address. The shop quotes from what you send.",
      path: `/s/${params.slug}/project`,
    }),
  component: ShopProject,
});

function ShopProject() {
  const { slug } = Route.useParams();
  const shop = useQuery({
    queryKey: ["public-shop", slug],
    queryFn: () => getPublicShop({ data: slug }),
    retry: false,
  });
  const shopName = shop.data?.name ?? "This shop";
  const offered = workTypesFor((shop.data?.trades ?? []).join(","));
  const [pickedWorkId, setPickedWorkId] = useState("");
  // One tap to change; the shop's own trade is already selected.
  const workId = pickedWorkId || defaultWorkId({ name: shop.data?.name, slug }, offered);
  const [skippedDetails, setSkippedDetails] = useState(false);
  // Kept apart from the measurements so skipping or changing the work never loses it.
  const [note, setNote] = useState("");
  const [takeoff, setTakeoff] = useState<Record<string, string>>({});
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [addressLine, setAddressLine] = useState("");
  const [city, setCity] = useState("");
  const [state, setState] = useState("GA");
  const [zip, setZip] = useState("");
  const [opened, setOpened] = useState<{
    inviteUrl: string | null;
    needsSignIn: boolean;
    work: string;
  } | null>(null);
  const claimed = useAddressClaimed(addressLine, zip);
  const work = workFromId(workId);

  const save = useMutation({
    mutationFn: () =>
      startPublicProject({
        data: { slug, name, email, phone, addressLine, city, state, zip, workId, takeoff: skippedDetails ? {} : takeoff, note },
      }),
    onSuccess: (res) => {
      setOpened({ inviteUrl: res.inviteUrl, needsSignIn: res.needsSignIn, work: res.work });
      toast.success(`${shopName} has your request.`);
    },
    onError: (err) => toast.error(err instanceof Error ? err.message : "Could not send the request."),
  });

  function pickWork(id: string) {
    setPickedWorkId(id);
    // Nothing is pre-filled: only answers the homeowner gives are sent.
    setTakeoff((cur) => (cur.__work === id ? cur : { __work: id }));
  }

  return (
    <div className="min-h-screen bg-background">
      <PublicHeader compact path="public">
        <Button asChild variant="outline" size="sm">
          <Link to="/s/$slug" params={{ slug }}>
            {shopName}
          </Link>
        </Button>
        <Button asChild variant="outline" size="sm">
          <Link to="/s/$slug/book" params={{ slug }}>
            Schedule Today
          </Link>
        </Button>
      </PublicHeader>
      <main className="mx-auto max-w-xl space-y-6 px-4 py-8 sm:px-6">
        <div className="space-y-2">
          <p className="text-sm font-medium tracking-wide text-primary">{shopName}</p>
          <h1 className="font-display text-3xl font-medium tracking-tight">Request an estimate</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Pick the work, answer the measurements for that job, then give the address. {shopName}{" "}
            quotes from what you send. Everything about the job is optional. If you are not sure,
            keep going.
          </p>
          <ShopCallLink phone={shop.data?.phone} shopName={shop.data ? shopName : undefined} />
        </div>
        {shop.error ? (
          <p className="text-sm text-destructive">This shop link is not live yet.</p>
        ) : opened ? (
          <section className="space-y-3 rounded-xl bg-card p-5 shadow-[var(--shadow-border)]">
            <h2 className="font-display text-xl font-medium">{opened.work} request sent</h2>
            <p className="text-sm text-muted-foreground">
              {shopName} has your request and will call or write back with an estimate.
            </p>
            <ShopCallLink phone={shop.data?.phone} shopName={shopName} lead="Need it sooner? Call" />
            {opened.inviteUrl ? (
              <Button asChild>
                <a href={opened.inviteUrl}>View this request</a>
              </Button>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  This address already has a Property Record. Sign in to see this request in it.
                </p>
                <Button asChild>
                  <Link to="/login" search={{ role: "homeowner", next: "/home" }}>
                    Sign in to your record
                  </Link>
                </Button>
              </>
            )}
          </section>
        ) : (
          <form
            className="space-y-5"
            onSubmit={(e) => {
              e.preventDefault();
              const checked = validateLeadContact({ name, email, phone, addressLine });
              if (!checked.ok) {
                toast.error(checked.error);
                return;
              }
              save.mutate();
            }}
          >
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">1. What do you need? (tap to change)</legend>
              {offered.length === 0 ? (
                <p className="text-sm text-muted-foreground">This shop has not published categories yet.</p>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {offered.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => pickWork(item.id)}
                      className={cn(
                        "rounded-full px-3 py-1.5 text-sm shadow-[var(--shadow-border)]",
                        workId === item.id ? "bg-primary text-primary-foreground" : "bg-card",
                      )}
                    >
                      {item.name}
                    </button>
                  ))}
                </div>
              )}
            </fieldset>
            {work ? (
              <fieldset className="space-y-3">
                <legend className="text-sm font-medium">2. About the job (optional)</legend>
                {skippedDetails ? (
                  <p className="text-sm text-muted-foreground">
                    No problem. {shopName} will go over the details with you.{" "}
                    <button
                      type="button"
                      className="underline underline-offset-4"
                      onClick={() => setSkippedDetails(false)}
                    >
                      Add details
                    </button>
                  </p>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">
                      {work.blurb} Answer what you know. Blank is fine.
                    </p>
                    <TakeoffFields
                      work={work}
                      inputs={takeoff}
                      onChange={(key, value) => setTakeoff((s) => ({ ...s, [key]: value }))}
                      allowEmpty
                      optional
                    />
                    <Button type="button" variant="outline" size="sm" onClick={() => setSkippedDetails(true)}>
                      I'm not sure, continue
                    </Button>
                  </>
                )}
              </fieldset>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="lead-note">Anything else for the quote (optional)</Label>
              <Textarea
                id="lead-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={MAX_NOTE}
                rows={3}
                placeholder="Access, colors you already bought, rooms to skip, timing"
              />
            </div>
            <fieldset className="space-y-3">
              <legend className="text-sm font-medium">3. Who and where (a phone or email, and the street)</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" value={name} onChange={(e) => setName(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="phone">Phone (best number to call back)</Label>
                  <Input
                    id="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="email">Email (optional if you gave a phone)</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="address">Street address</Label>
                  <Input id="address" value={addressLine} onChange={(e) => setAddressLine(e.target.value)} required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="city">City</Label>
                  <Input id="city" value={city} onChange={(e) => setCity(e.target.value)} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="state">State</Label>
                    <Input id="state" value={state} onChange={(e) => setState(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="zip">ZIP</Label>
                    <Input id="zip" value={zip} onChange={(e) => setZip(e.target.value)} />
                  </div>
                </div>
              </div>
              <AddressClaimNote claimed={claimed} returning />
            </fieldset>
            <Button type="submit" disabled={save.isPending || shop.isLoading || !workId}>
              {save.isPending ? "Sending…" : "Send request"}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
