import { displayPhone, telHref } from "@/lib/housefile/estimate-form";

/** Tap-to-call line for a shop. Renders nothing when the shop has no dialable phone. */
export function ShopCallLink({
  phone,
  shopName,
  lead = "Prefer to talk? Call",
}: {
  phone: string | null | undefined;
  shopName?: string;
  lead?: string;
}) {
  const href = telHref(phone);
  if (!href) return null;
  return (
    <p className="text-sm text-muted-foreground" data-testid="shop-call-link">
      {lead}{shopName ? ` ${shopName}` : ""}{" "}
      <a href={href} className="font-medium text-foreground underline underline-offset-4">
        {displayPhone(phone)}
      </a>
    </p>
  );
}
