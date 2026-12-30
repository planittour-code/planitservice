import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { Eye, EyeOff } from "lucide-react";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { TermsAgree } from "@/components/legal-doc";
import { Mark } from "@/components/logo";
import { PublicHeader } from "@/components/site-chrome";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { GROK_PROVIDERS, authClient, authEnabled, clearSignedOutFlag, grokOauthOnThisHost, justSignedOut, signIn } from "@/lib/auth/client";
import { signInErrorMessage } from "@/lib/auth/sign-in-error";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { namedShopInviteToken, safeNextPath } from "@/lib/housefile/invite";
import { useAudience } from "@/lib/housefile/use-audience";
import { pageHead } from "@/lib/seo";

const searchSchema = z.object({
  invite: z.preprocess((v) => namedShopInviteToken(v), z.string().optional()),
  email: z.string().optional(),
  next: z.string().optional(),
  role: z.string().optional(),
});

export const Route = createFileRoute("/login")({
  validateSearch: (s) => searchSchema.parse(s),
  head: () =>
    pageHead({
      title: "Sign in",
      description: "Sign in to PlanitService as a homeowner, contractor, or property manager.",
      path: "/login",
    }),
  component: Login,
});

function isShopDestination(path: string) {
  return path === "/app" || path.startsWith("/app/");
}

function inviteFromShopNext(path: string) {
  if (!path.startsWith("/app/new")) return undefined;
  const query = path.includes("?") ? path.slice(path.indexOf("?") + 1) : "";
  return namedShopInviteToken(new URLSearchParams(query).get("invite"));
}

function isHouseDestination(path: string) {
  return path === "/home" || path.startsWith("/home/");
}

function isTransferDestination(path: string) {
  return path.startsWith("/claim/") || path.startsWith("/transfer/confirm/");
}

function isManageDestination(path: string) {
  return path === "/manage" || path.startsWith("/manage/");
}

function Login() {
  const search = Route.useSearch();
  const { user, isPending } = useCurrentUserState();
  const { audience, isPending: audiencePending } = useAudience();
  const manager =
    search.role === "manager" ||
    search.next === "/manage" ||
    Boolean(search.next?.startsWith("/manage/"));
  const contractor =
    search.role === "contractor" || Boolean(search.next?.startsWith("/app"));
  const homeowner =
    search.role === "homeowner" ||
    Boolean(search.next?.startsWith("/claim/")) ||
    Boolean(search.next?.startsWith("/transfer/confirm/")) ||
    (Boolean(search.invite) && !contractor && !manager);
  const next = safeNextPath(search.next, homeowner ? "/home" : manager ? "/manage" : "/app");
  const shopInvite =
    inviteFromShopNext(next) || (contractor ? namedShopInviteToken(search.invite) : undefined);
  const houseInvite = !contractor && !manager ? namedShopInviteToken(search.invite) : undefined;
  // Keep the path the form asked for. Dual-hat logins (paid shop + houses) must
  // still land on Houses when this page was opened as a homeowner sign-in.
  const after = shopInvite
    ? `/app/new?invite=${encodeURIComponent(shopInvite)}`
    : houseInvite
      ? `/invite/${houseInvite}`
      : isShopDestination(next) ||
          isManageDestination(next) ||
          isHouseDestination(next) ||
          isTransferDestination(next)
        ? next
        : "/login";
  const invitedSales = contractor && Boolean(search.email) && !shopInvite;
  const canCreateAccount = homeowner || invitedSales;
  const [mode, setMode] = useState<"in" | "up">(houseInvite || invitedSales ? "up" : "in");
  const [email, setEmail] = useState(search.email ?? "");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (isPending) {
    return (
      <main className="min-h-screen bg-background">
        <div className="mx-auto max-w-5xl px-5 py-8">
          <div className="h-10 w-40 animate-pulse rounded-md bg-muted" />
        </div>
      </main>
    );
  }

  if (user && !justSignedOut()) {
    if (shopInvite) {
      return <Navigate to="/app/new" search={{ invite: shopInvite }} />;
    }
    if (houseInvite) {
      return <Navigate to="/invite/$token" params={{ token: houseInvite }} />;
    }
    const proposalId = next.match(/^\/app\/proposals\/([^/?#]+)$/)?.[1];
    if (proposalId) {
      return <Navigate to="/app/proposals/$id" params={{ id: proposalId }} />;
    }
    if (next.startsWith("/app/new")) {
      const params = new URLSearchParams(next.split("?")[1] ?? "");
      return (
        <Navigate
          to="/app/new"
          search={{
            work: params.get("work") ?? undefined,
            address: params.get("address") ?? undefined,
            city: params.get("city") ?? undefined,
            state: params.get("state") ?? undefined,
            zip: params.get("zip") ?? undefined,
            rfp: params.get("rfp") ?? undefined,
            invite: params.get("invite") ?? undefined,
          }}
        />
      );
    }
    if (next.startsWith("/claim/")) {
      const token = next.slice("/claim/".length).split(/[?#]/)[0];
      if (token) return <Navigate to="/claim/$token" params={{ token }} />;
    }
    if (next.startsWith("/transfer/confirm/")) {
      const token = next.slice("/transfer/confirm/".length).split(/[?#]/)[0];
      if (token) return <Navigate to="/transfer/confirm/$token" params={{ token }} />;
    }
    if (isManageDestination(next) || manager) {
      if (audiencePending) {
        return (
          <main className="min-h-screen bg-background">
            <div className="mx-auto max-w-5xl px-5 py-8">
              <div className="h-10 w-40 animate-pulse rounded-md bg-muted" />
            </div>
          </main>
        );
      }
      if (audience.hats.manager) {
        if (next.startsWith("/manage/add")) return <Navigate to="/manage/add" />;
        return <Navigate to="/manage" />;
      }
      return <Navigate to="/manage/open" />;
    }
    if (next.startsWith("/home/add")) {
      // Keep ?type=commercial (and the rest of the add-property query) from a Commercial Property sign-up.
      const addSearch = Object.fromEntries(new URLSearchParams(next.includes("?") ? next.slice(next.indexOf("?") + 1) : ""));
      return <Navigate to="/home/add" search={addSearch} />;
    }
    if (homeowner || isHouseDestination(next)) {
      return <Navigate to="/home" />;
    }
    if (contractor || (isShopDestination(next) && Boolean(search.next))) {
      return <Navigate to="/app" />;
    }
    if (audiencePending) {
      return (
        <main className="min-h-screen bg-background">
          <div className="mx-auto max-w-5xl px-5 py-8">
            <div className="h-10 w-40 animate-pulse rounded-md bg-muted" />
          </div>
        </main>
      );
    }
    if (audience.hats.contractor) {
      return <Navigate to="/app" />;
    }
    if (audience.hats.manager) {
      if (next.startsWith("/manage/add")) return <Navigate to="/manage/add" />;
      return <Navigate to="/manage" />;
    }
    if (audience.hats.homeowner) {
      return <Navigate to="/home" />;
    }
    return <Navigate to="/app" />;
  }

  async function onEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "up" && canCreateAccount) {
        const res = await authClient.signUp.email({
          email,
          password,
          name: name || email.split("@")[0],
        });
        if (res.error) throw new Error(res.error.message || "Could not create account");
      } else {
        const res = await authClient.signIn.email({ email, password });
        if (res.error) throw new Error(res.error.message || "Could not sign in");
      }
      clearSignedOutFlag();
      window.location.href = after;
    } catch (err) {
      setError(mode === "in" ? signInErrorMessage(err) : err instanceof Error ? err.message : "Could not create account");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen bg-background">
      <PublicHeader path="public">
        <Link to="/" className="rounded-sm px-3 py-2 text-sm font-semibold text-white/90 hover:bg-white/10 hover:text-white">
          Back
        </Link>
      </PublicHeader>
      <div className="mx-auto grid max-w-5xl gap-10 px-5 py-8 md:grid-cols-2 md:items-center">
        <div className="space-y-4">
          <Mark className="size-14 rounded-lg bg-secondary shadow-[var(--shadow-border)]" />
          <p className="text-sm font-medium tracking-wide text-secondary">
            {homeowner
              ? "For the homeowner"
              : manager
                ? "For property managers"
                : invitedSales
                  ? "For the sales team"
                  : "For contractors"}
          </p>
          <h1 className="font-display text-4xl font-semibold tracking-tight md:text-5xl">
            {homeowner
              ? "Keep the record. Call the shop back."
              : manager
                ? "Sign in to the houses you manage."
                : invitedSales
                  ? "Create your login. Quote from this shop."
                  : "Sign in. Quote the next visit."}
          </h1>
          <p className="max-w-md text-muted-foreground">
            {homeowner
              ? "Jobs, warranties, known shops, and maintenance at the address. Requesting estimates is free for homeowners."
              : manager
                ? "Records, a maintenance calendar, and Request Estimates when a house needs bids. Add a house from the portfolio."
                : invitedSales
                  ? "The shop invited this email. Create a password to open your contractor page. Your materials and quotes stay on your page."
                  : "Quote onto the File so you are the known shop. Catch Request Estimates in the categories you offer and the area you work."}
          </p>
        </div>
        <div className="rounded-xl bg-card p-6 shadow-[var(--shadow-border)]">
          {authEnabled ? (
            <div className="space-y-3">
              {homeowner && grokOauthOnThisHost() &&
                GROK_PROVIDERS.map((p) => (
                  <Button
                    key={p.providerId}
                    type="button"
                    variant="outline"
                    className="w-full"
                    onClick={() => signIn(p.providerId, { callbackURL: after })}
                  >
                    Continue with {p.label}
                  </Button>
                ))}
              {homeowner && grokOauthOnThisHost() && mode === "up" && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Continuing with Google or X agrees to the{" "}
                  <Link to="/terms" className="underline underline-offset-2">
                    Terms
                  </Link>
                  ,{" "}
                  <Link to="/saas" className="underline underline-offset-2">
                    SaaS
                  </Link>
                  ,{" "}
                  <Link to="/aup" className="underline underline-offset-2">
                    AUP
                  </Link>
                  , and{" "}
                  <Link to="/sla" className="underline underline-offset-2">
                    SLA
                  </Link>
                  .
                </p>
              )}
              {homeowner && grokOauthOnThisHost() && (
                <div className="flex items-center gap-3 py-2">
                  <div className="h-px flex-1 bg-border" />
                  <span className="text-xs text-muted-foreground">or email</span>
                  <div className="h-px flex-1 bg-border" />
                </div>
              )}
              <form className="space-y-2" onSubmit={(e) => void onEmail(e)}>
                {mode === "up" && canCreateAccount && (
                  <div className="space-y-1">
                    <Label htmlFor="name">Your name</Label>
                    <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                )}
                <div className="space-y-1">
                  <Label htmlFor="email">Email</Label>
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    readOnly={invitedSales && mode === "up"}
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-3">
                    <Label htmlFor="password">Password</Label>
                    {mode === "in" && (
                      <Link
                        to="/forgot-password"
                        search={{
                          email: email || undefined,
                          next: search.next,
                          role: search.role,
                        }}
                        className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                      >
                        Forgot password?
                      </Link>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "up" ? "new-password" : "current-password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      minLength={8}
                      className="pr-11"
                    />
                    <button
                      type="button"
                      className="absolute inset-y-0 right-0 grid w-11 place-items-center text-muted-foreground hover:text-foreground"
                      onClick={() => setShowPassword((open) => !open)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      aria-pressed={showPassword}
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </div>
                {error && <p className="text-sm text-destructive">{error}</p>}
                {mode === "up" && canCreateAccount && <TermsAgree id="login-agree-terms" />}
                <Button type="submit" className="w-full" disabled={busy}>
                  {busy ? "Working…" : mode === "up" && canCreateAccount ? "Create account" : "Sign in"}
                </Button>
              </form>
              {canCreateAccount ? (
                <button
                  type="button"
                  className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
                  onClick={() => setMode(mode === "up" ? "in" : "up")}
                >
                  {mode === "up"
                    ? "Already have an account? Sign in"
                    : invitedSales
                      ? "Already have a password? Sign in"
                      : "New here? Create an account"}
                </button>
              ) : null}
              {!homeowner && !invitedSales ? (
                <p className="text-center text-sm text-muted-foreground">
                  New shop?{" "}
                  <Link
                    to="/shop/open"
                    search={{ intent: "up" }}
                    className="underline underline-offset-2 hover:text-foreground"
                  >
                    Open a Shop
                  </Link>
                  {" · "}
                  New portfolio?{" "}
                  <Link
                    to="/manage/open"
                    search={{ intent: "up" }}
                    className="underline underline-offset-2 hover:text-foreground"
                  >
                    Open a portfolio
                  </Link>
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">Sign-in is disabled.</p>
          )}
        </div>
      </div>
    </main>
  );
}
