import { createServerFn } from "@tanstack/react-start";
import { linePhotoCategory, STREET_VIEW_CONFIRM_FACT_KEY, type StreetViewStatus } from "./proposal-media";
import { isCategoryMarkerTrade, tradeForSave } from "./catalog";
import { SLOT_BY_ID, type BookSlotId } from "./book";
import { authMiddleware, optionalAuthMiddleware } from "@/lib/auth/middleware";
import { dbSource, getSql, withTransaction, type Sql } from "@/lib/db";
import {
  completeWorkOrderForProposal,
  ensureWorkOrder,
  reopenWorkOrder,
  loadWorkOrderForProposal,
  createNextVisitWorkOrder,
  loadVisitSeries,
  seriesFinished,
  setProposalVisitCount,
  type VisitSeries,
  setWorkOrderStatus,
  syncWorkOrderStartFromProposal,
  updateWorkOrderFields,
  updateWorkOrderActualTimes,
  workOrderStatusForProposal,
  type WorkOrderBundle,
  normalizeAssigneeEmail,
  type AssignmentNotifier,
  type WorkOrderPatch,
  type WorkOrderPublicStatus as WorkOrderPublicStatusLite,
} from "./work-orders";
import {
  addShopWorker,
  listShopWorkers,
  setShopWorkerEmploymentType,
  type ShopWorker,
  type ShopWorkersResult,
} from "./workers";
import {
  addTeamMemberRecord,
  normalizeTeamRole,
  removeTeamMemberRecord,
  teamMemberForResend,
} from "./team";
import {
  isJobNimbusEnabledCompany,
  isJobNimbusWorkOrderType,
  jobNimbusPanelInfo,
  syncWorkOrderToJobNimbus,
  type JobNimbusPanelInfo,
  type JobNimbusSyncResult,
  type JobNimbusWorkOrderType,
} from "./jobnimbus";
import { acceptProposalVerbalForShop } from "./verbal-accept";
import {
  answerCustomerNote,
  confirmCustomerNote,
  loadCustomerNotes,
  type CustomerNote,
  type NoteSourceKind,
} from "./note-followups";
import {
  addInvoiceNote,
  ensureInvoiceForWorkOrder,
  invoiceSeqLabel,
  listInvoicesForProperty,
  loadInvoice,
  loadInvoiceForWorkOrder,
  markInvoicePaid,
  markInvoiceSent,
  renderInvoiceText,
  retractInvoicePayment,
  updateDraftInvoice,
  voidInvoice,
  type Actor as InvoiceActor,
  type InvoiceBundle,
  type InvoicePatch,
  type InvoiceSummary,
} from "./invoices";
import { LEGAL_EMAIL } from "@/lib/legal";
import { MANAGE_INCLUDED } from "./pricing";
import { applyPriceBook, assertBookPrices, catalogFor, hydrateBook, parseBookCsv, parseBookPhoto, STARTER_BOOK, type PriceBookItem } from "./book";
import {
  KIT_SEEDS,
  catalogHeaderFromCsv,
  isCatalogCsvHeader,
  kitPhotosPayload,
  parseCatalogCsv,
  parseKitPhotos,
  parseKitPrice,
  type WorkKit,
  type WorkKitItem,
} from "./kits";
import { FIELD_CATALOG } from "./fields";
import { coverLetter } from "./cover-letter";
import {
  clientForExistingHouse,
  lookupQuoteClientMatches,
  shopPeopleFor,
} from "./quote-client";
import { estimateEmailSubject } from "./estimate-email";
import { num, shopSlugFromName, slugToken } from "./format";
import {
  filledSocials,
  normalizeHttpUrl,
  PROFILE_HAT_ORDER,
  profileSlugFromName,
  type ProfileHat,
  type UserProfile,
} from "./profile";
import { acceptPaymentLink, shopPaymentLinkForWork } from "./payment";
import {
  addressKey,
  assertAddressAvailable,
  CLAIMED_ADDRESS_MESSAGE,
  claimedAddressMatch,
  findClaimedByOther,
  normalizeStreetKey,
  sameAddress,
} from "./address-claim";
import { geocodeLine, parseStreet, standardizeFromCensus, suggestFromPhoton, type AddressHit } from "./geocode";
import {
  ESTIMATE_KEY,
  estimatePhotos,
  estimateReady,
  parseEstimateLines,
  toQuoteLines,
} from "./estimate-lines";
import {
  buildQuote,
  customWorkId,
  factsFromTakeoff,
  canonicalTradeId,
  parseTradeLogos,
  parseTradeTokens,
  serializeTradeLogos,
  workForTemplate,
  workFromId,
  workTypesFor,
  WORK_BY_ID,
} from "./quote";
import type {
  AddressTease,
  Company,
  CompanyMember,
  HouseCompany,
  HouseFile,
  InvoiceSalesRep,
  Job,
  JobSpec,
  JobWithSpecs,
  WarrantyRecord,
  Property,
  PropertyFact,
  PropertyListRow,
  PropertyPhoto,
  Proposal,
  ProposalBundle,
  ProposalDelivery,
  ProposalEvent,
  ProposalItem,
  ProposalListRow,
  ProposalSend,
  ShopClientRow,
  ShopScheduleItem,
  ShopWorkRow,
  ProposalMessage,
  Template,
  TemplateItem,
  HomeownerHouse,
  HomeownerPlan,
  HomeownerProfile,
  MaintenanceTask,
  Portfolio,
  PortfolioAcceptedEstimate,
  PortfolioHouse,
  PortfolioMember,
  PortfolioOwner,
  PortfolioRole,
  PortfolioUpcoming,
  PropertyPlan,
  PropertyTransfer,
  FileWorkInvite,
  KnownProvider,
  Rfp,
  RfpQuote,
  ShopRole,
  UserProfileRow,
} from "./types";
import { warrantyExpiry } from "./warranty";
import {
  assertEstimateSendable,
  estimateIdempotencyScope,
  parseEstimateSendInput,
  type EstimateSendInput,
} from "./estimate-send";
import {
  houseMaintenanceStatus,
  isCadence,
  isUpcomingTask,
  maintenanceRank,
  missingMaintenanceItems,
  nextDue,
  scheduleCadence,
  nextOpenTask,
  parseIsoDate,
  relevantTaskDate,
  sundayOfWeek,
  taskStatus,
  todayIso,
} from "./maintain";

const HOUSEHOLD_COMPANY = "co_household";

function asCompany(row: Company): Company {
  return {
    ...row,
    logo_src: row.logo_src ?? null,
    trade_logos: row.trade_logos ?? null,
    agreement: row.agreement ?? null,
    terms: row.terms ?? null,
    trades: row.trades ?? null,
    onboarded_at: row.onboarded_at ?? null,
    shop_paid_at: row.shop_paid_at ?? null,
    payment_terms: row.payment_terms ?? null,
    payment_link: row.payment_link ?? null,
    paint_payment_link: row.paint_payment_link ?? null,
    kits_seeded_at: row.kits_seeded_at ?? null,
    slug: row.slug ?? null,
    stripe_customer_id: row.stripe_customer_id ?? null,
    stripe_subscription_id: row.stripe_subscription_id ?? null,
    extra_seats: num(row.extra_seats),
  };
}

async function ensureShopSlug(sql: Sql, company: Company): Promise<Company> {
  if (company.slug) return company;
  let slug = shopSlugFromName(company.name);
  for (let i = 0; i < 8; i++) {
    const taken = await sql<{ id: string }>`
      select id from companies where slug = ${slug} and id <> ${company.id} limit 1
    `;
    if (!taken[0]) {
      try {
        await sql`update companies set slug = ${slug} where id = ${company.id}`;
        return { ...company, slug };
      } catch {
        // Unique race — pick another slug.
      }
    }
    slug = `${shopSlugFromName(company.name)}-${slugToken().slice(0, 4)}`;
  }
  slug = `shop-${slugToken()}`;
  await sql`update companies set slug = ${slug} where id = ${company.id}`;
  return { ...company, slug };
}

function publicCompany(c: Company): HouseCompany {
  return {
    id: c.id,
    name: c.name,
    trade: c.trade,
    phone: c.phone,
    email: c.email,
    website: c.website ?? null,
    street: c.street ?? null,
    city: c.city ?? null,
    state: c.state ?? null,
    zip: c.zip ?? null,
    logo_src: c.logo_src ?? null,
    trade_logos: c.trade_logos ?? null,
    agreement: c.agreement ?? null,
    terms: c.terms ?? null,
    payment_terms: c.payment_terms ?? null,
    payment_link: c.payment_link ?? null,
  };
}

function parseSalesEmails(raw: string | null | undefined): string[] {
  if (!raw?.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\n]+/)) {
    const email = part.trim().toLowerCase();
    if (!isMail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
    if (out.length >= 2) break;
  }
  return out;
}

function joinSalesEmails(emails: string[]): string | null {
  const unique = parseSalesEmails(emails.join(","));
  return unique.length ? unique.join(",") : null;
}

async function salesRepFromEmail(
  sql: Sql,
  companyId: string,
  email: string,
): Promise<InvoiceSalesRep | null> {
  const key = email.trim().toLowerCase();
  if (!isMail(key)) return null;
  const member = await sql<{ email: string; user_id: string | null }>`
    select email, user_id from company_members
    where company_id = ${companyId} and lower(email) = ${key}
    limit 1
  `;
  const user = await sql<{ id: string; name: string | null; email: string | null }>`
    select id, name, email from "user" where lower(email) = ${key} limit 1
  `;
  const userId = member[0]?.user_id || user[0]?.id || null;
  let display: string | null = null;
  if (userId) {
    const profile = await sql<{ display_name: string | null }>`
      select display_name from user_profiles where user_id = ${userId} limit 1
    `;
    display = profile[0]?.display_name?.trim() || null;
  }
  const name =
    display ||
    user[0]?.name?.trim() ||
    (key.includes("@") ? key.split("@")[0]! : "");
  return { name: name || key, email: key };
}

async function salesRepsForProposal(sql: Sql, proposal: Proposal): Promise<InvoiceSalesRep[]> {
  const stored = parseSalesEmails(proposal.sales_emails);
  const emails = [...stored];
  if (emails.length === 0 && proposal.created_by) {
    const creator = await sql<{ email: string | null }>`
      select email from "user" where id = ${proposal.created_by} limit 1
    `;
    const mail = creator[0]?.email?.trim().toLowerCase() ?? "";
    if (isMail(mail)) emails.push(mail);
  }
  const out: InvoiceSalesRep[] = [];
  const seen = new Set<string>();
  for (const email of emails.slice(0, 2)) {
    if (seen.has(email)) continue;
    seen.add(email);
    const rep = await salesRepFromEmail(sql, proposal.company_id, email);
    if (rep) out.push(rep);
  }
  return out;
}

async function salesRepForProposal(sql: Sql, proposal: Proposal): Promise<InvoiceSalesRep | null> {
  const reps = await salesRepsForProposal(sql, proposal);
  return reps[0] ?? null;
}

async function teamDirectoryForShop(sql: Sql, company: Company): Promise<CompanyMember[]> {
  const members = await sql<CompanyMember>`
    select * from company_members where company_id = ${company.id} order by role, email
  `;
  const out: CompanyMember[] = [];
  const seen = new Set<string>();
  for (const member of members) {
    const email = member.email.trim().toLowerCase();
    if (!isMail(email) || seen.has(email)) continue;
    seen.add(email);
    const rep = await salesRepFromEmail(sql, company.id, email);
    out.push({ ...member, email, name: rep?.name ?? email.split("@")[0] });
  }
  const ownerMail = (company.email || "").trim().toLowerCase();
  if (isMail(ownerMail) && !seen.has(ownerMail)) {
    const ownerUser = await sql<{ email: string | null; name: string | null }>`
      select email, name from "user" where id = ${company.user_id} limit 1
    `;
    const email = (ownerUser[0]?.email || ownerMail).trim().toLowerCase();
    if (isMail(email) && !seen.has(email)) {
      const rep = await salesRepFromEmail(sql, company.id, email);
      out.unshift({
        id: `owner-${company.id}`,
        company_id: company.id,
        user_id: company.user_id,
        email,
        role: "owner",
        created_at: company.created_at,
        name: rep?.name ?? ownerUser[0]?.name ?? email.split("@")[0],
      });
    }
  }
  return out;
}

function hydrateItem<T extends { qty: number; unit_price: number; warranty_years: number | null }>(
  row: T,
): T {
  const extra = row as T & { unit_cost?: number | null };
  return {
    ...row,
    qty: num(row.qty),
    unit_price: num(row.unit_price),
    warranty_years: row.warranty_years == null ? null : num(row.warranty_years),
    ...(extra.unit_cost !== undefined
      ? { unit_cost: extra.unit_cost == null ? null : num(extra.unit_cost) }
      : {}),
  };
}

async function shopFor(
  sql: Sql,
  userId: string,
  email?: string | null,
): Promise<{ company: Company; role: ShopRole }> {
  const owned = await sql<Company>`
    select * from companies
    where user_id = ${userId} and id <> ${HOUSEHOLD_COMPANY}
    limit 1
  `;
  if (owned[0]) {
    await ensureOwnerMember(sql, owned[0], email);
    await ensureStarterBook(sql, owned[0].id);
    return { company: await ensureShopSlug(sql, asCompany(owned[0])), role: "owner" };
  }
  const byUser = await sql<(Company & { member_role: string })>`
    select c.*, m.role as member_role
    from company_members m
    join companies c on c.id = m.company_id
    where m.user_id = ${userId} and c.id <> ${HOUSEHOLD_COMPANY}
    limit 1
  `;
  if (byUser[0]) {
    const { member_role, ...rest } = byUser[0];
    const company = await ensureShopSlug(sql, asCompany(rest as Company));
    const role: ShopRole = member_role === "owner" ? "owner" : "sales";
    if (role === "sales") await copyOwnerCatalogToSales(sql, company.id, userId);
    return { company, role };
  }
  const normalized = email?.trim().toLowerCase() ?? "";
  if (normalized) {
    const byEmail = await sql<(Company & { member_id: string; member_role: string })>`
      select c.*, m.id as member_id, m.role as member_role
      from company_members m
      join companies c on c.id = m.company_id
      where lower(m.email) = ${normalized} and c.id <> ${HOUSEHOLD_COMPANY}
      limit 1
    `;
    if (byEmail[0]) {
      await sql`update company_members set user_id = ${userId} where id = ${byEmail[0].member_id}`;
      const { member_id: _id, member_role, ...rest } = byEmail[0];
      const company = await ensureShopSlug(sql, asCompany(rest as Company));
      const role: ShopRole = member_role === "owner" ? "owner" : "sales";
      if (role === "sales") await copyOwnerCatalogToSales(sql, company.id, userId);
      return { company, role };
    }
  }
  throw new Error("Open a shop to send estimates.");
}

async function requirePaidShop(sql: Sql, userId: string, email?: string | null) {
  const shop = await shopFor(sql, userId, email);
  if (!shop.company.shop_paid_at) {
    throw new Error("Open a shop to send estimates.");
  }
  return shop;
}

/** Owner catalog is the shared shop copy. Sales catalogs are private copies. */
function catalogOwnerId(role: ShopRole, userId: string): string | null {
  return role === "sales" ? userId : null;
}

async function copyOwnerCatalogToSales(sql: Sql, companyId: string, salesUserId: string) {
  const company = await sql<{ trades: string | null }>`
    select trades from companies where id = ${companyId} limit 1
  `;

  const kits = await sql<{ c: number }>`
    select count(*)::int as c from work_kits
    where company_id = ${companyId} and owner_id = ${salesUserId}
  `;
  if (num(kits[0]?.c) === 0) {
    const ownerKits = await sql<Omit<WorkKit, "items">>`
      select * from work_kits
      where company_id = ${companyId} and owner_id is null
      order by work_id, sort_order, name
    `;
    if (ownerKits.length === 0) {
      await seedStarterKits(sql, companyId, parseTradeTokens(company[0]?.trades), salesUserId);
    } else {
      for (const kit of ownerKits) {
        const kitId = crypto.randomUUID();
        await sql`
          insert into work_kits (id, company_id, work_id, name, sort_order, owner_id)
          values (${kitId}, ${companyId}, ${kit.work_id}, ${kit.name}, ${kit.sort_order}, ${salesUserId})
        `;
        const lines = await sql<Omit<WorkKitItem, "photos"> & { photos: unknown }>`
          select * from work_kit_items where kit_id = ${kit.id} order by sort_order
        `;
        let order = 0;
        for (const line of lines) {
          await sql`
            insert into work_kit_items (id, kit_id, sort_order, name, description, qty, unit, slot, price, photos)
            values (
              ${crypto.randomUUID()}, ${kitId}, ${order}, ${line.name}, ${line.description},
              ${line.qty}, ${line.unit}, ${line.slot}, ${parseKitPrice(line.price)}, ${kitPhotosPayload(parseKitPhotos(line.photos))}
            )
          `;
          order += 1;
        }
      }
    }
  }

  const products = await sql<{ c: number }>`
    select count(*)::int as c from price_book
    where company_id = ${companyId} and owner_id = ${salesUserId}
  `;
  if (num(products[0]?.c) > 0) return;

  const { copyOwnerProductsToSalesCatalog } = await import("./price-book-category");
  await copyOwnerProductsToSalesCatalog(sql, companyId, salesUserId);
}

async function companyFor(sql: Sql, userId: string, email?: string | null): Promise<Company> {
  return (await requirePaidShop(sql, userId, email)).company;
}

async function ensureOwnerMember(sql: Sql, company: Company, email?: string | null) {
  const mail = (email || company.email || `owner-${company.id}@local`).trim().toLowerCase();
  await sql`
    insert into company_members (id, company_id, user_id, email, role)
    values (${crypto.randomUUID()}, ${company.id}, ${company.user_id}, ${mail}, ${"owner"})
    on conflict (company_id, email) do update set user_id = excluded.user_id, role = ${"owner"}
  `;
}

async function ensureStarterBook(sql: Sql, companyId: string) {
  const count = await sql<{ c: number }>`
    select count(*)::int as c from price_book where company_id = ${companyId} and owner_id is null
  `;
  if (num(count[0]?.c) > 0) return;
  for (const row of STARTER_BOOK) {
    await sql`
      insert into price_book (
        id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
        cost, sell, warranty_years, warranty_terms
      ) values (
        ${crypto.randomUUID()}, ${companyId}, ${row.trade}, ${row.slot}, ${row.manufacturer},
        ${row.product_name}, ${row.sku}, ${row.color}, ${row.unit},
        ${row.cost}, ${row.sell}, ${row.warranty_years}, ${row.warranty_terms}
      )
    `;
  }
}

async function ensureDemoPending(sql: Sql, companyId: string) {
  const maple = await sql<Property>`
    select * from properties
    where company_id = ${companyId} and address_line = ${"142 Maple Street"}
    limit 1
  `;
  if (!maple[0]) return;
  const existing = await sql<{ id: string }>`
    select id from proposals where property_id = ${maple[0].id} and status = ${"pending"} limit 1
  `;
  if (existing[0]) return;
  const proposalId = crypto.randomUUID();
  await sql`
    insert into proposals (
      id, company_id, property_id, template_id, share_token, title, status, cover_note, sent_at
    ) values (
      ${proposalId}, ${companyId}, ${maple[0].id}, ${"tmpl_windows"}, ${slugToken()},
      ${"Window replacement — Marvin Essential"}, ${"pending"},
      ${"Twelve openings. Sales picked Marvin Essential. The yard cost is not in materials yet."},
      ${null}
    )
  `;
  const lines: {
    sort: number;
    name: string;
    description: string;
    qty: number;
    unit: string;
    price: number;
    cost: number | null;
    category: string;
    manufacturer: string | null;
    product: string | null;
    years: number | null;
    terms: string | null;
  }[] = [
    {
      sort: 1,
      name: "Remove and haul",
      description: "Wood divided-lite, 1998. Openings covered same day.",
      qty: 12,
      unit: "ea",
      price: 55,
      cost: null,
      category: "demo",
      manufacturer: null,
      product: null,
      years: null,
      terms: null,
    },
    {
      sort: 2,
      name: "Marvin Essential",
      description: "Unit, flashing, and install. Low-E glass. Yard cost proposed — not yet in materials.",
      qty: 12,
      unit: "ea",
      price: 672,
      cost: 480,
      category: "window",
      manufacturer: "Marvin",
      product: "Essential",
      years: 20,
      terms: "20-year glass. 10-year hardware when registered.",
    },
    {
      sort: 3,
      name: "Interior casing and stool",
      description: "New casing at each opening.",
      qty: 12,
      unit: "ea",
      price: 95,
      cost: null,
      category: "trim",
      manufacturer: null,
      product: null,
      years: null,
      terms: null,
    },
  ];
  for (const item of lines) {
    await sql`
      insert into proposal_items (
        id, proposal_id, sort_order, name, description, qty, unit, unit_price, unit_cost,
        included, optional, category, manufacturer, product_name, sku, color,
        warranty_years, warranty_terms
      ) values (
        ${crypto.randomUUID()}, ${proposalId}, ${item.sort}, ${item.name}, ${item.description},
        ${item.qty}, ${item.unit}, ${item.price}, ${item.cost},
        ${true}, ${false}, ${item.category}, ${item.manufacturer},
        ${item.product}, ${null}, ${null}, ${item.years}, ${item.terms}
      )
    `;
  }
  await sql`
    insert into proposal_messages (id, proposal_id, author_role, author_name, body)
    values (
      ${crypto.randomUUID()}, ${proposalId}, ${"contractor"}, ${"Sales"},
      ${"Quoted Marvin Essential at $480 a unit from the yard. Cost is not in materials. Margaret should not see this until you approve the number."}
    )
  `;
}

async function requireOwnedProperty(sql: Sql, companyId: string, propertyId: string) {
  const rows = await sql<Property>`
    select * from properties where id = ${propertyId} and company_id = ${companyId} limit 1
  `;
  if (!rows[0]) throw new Error("Property not found");
  return rows[0];
}

async function userIdForEmail(sql: Sql, email: string): Promise<string | null> {
  const rows = await sql<{ id: string }>`
    select id from "user" where lower(email) = ${email.trim().toLowerCase()} limit 1
  `;
  return rows[0]?.id ?? null;
}

async function bindHomeownerByEmail(sql: Sql, userId: string, email: string) {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return;
  const candidates = await sql<Property>`
    select * from properties
    where company_id = ${HOUSEHOLD_COMPANY}
      and lower(homeowner_email) = ${normalized}
      and homeowner_user_id is null
  `;
  for (const row of candidates) {
    const claimed = await findClaimedByOther(sql, {
      addressLine: row.address_line,
      zip: row.zip,
      userId,
      exceptPropertyId: row.id,
    });
    if (claimed) continue;
    await sql`
      update properties
      set homeowner_user_id = ${userId},
          invite_status = ${"claimed"}
      where id = ${row.id} and homeowner_user_id is null
    `;
  }
}

async function attachHomeownerIfKnown(sql: Sql, propertyId: string, email: string) {
  const userId = await userIdForEmail(sql, email);
  if (!userId) return;
  const property = (
    await sql<Property>`select * from properties where id = ${propertyId} limit 1`
  )[0];
  if (!property || property.homeowner_user_id) return;
  const claimed = await findClaimedByOther(sql, {
    addressLine: property.address_line,
    zip: property.zip,
    userId,
    exceptPropertyId: property.id,
  });
  if (claimed) return;
  await sql`
    update properties
    set homeowner_user_id = ${userId}
    where id = ${propertyId} and homeowner_user_id is null
  `;
}

function asBool(value: unknown) {
  return value === true || value === "true" || value === 1 || value === "1" || value === "t";
}

function listRowFromCounts(p: PropertyListRow): PropertyListRow {
  return {
    ...p,
    is_primary_residence: asBool(p.is_primary_residence),
    fact_count: num(p.fact_count),
    photo_count: num(p.photo_count),
    job_count: num(p.job_count),
    open_proposal_count: num(p.open_proposal_count),
    last_job_title: p.last_job_title ?? null,
    last_job_at: p.last_job_at ?? null,
  };
}

function isMail(value: string | null | undefined): value is string {
  const email = value?.trim().toLowerCase() ?? "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

type ReviewParty = { to: string; name: string };

function addReviewParty(list: ReviewParty[], seen: Set<string>, to: string | null | undefined, name: string) {
  if (!isMail(to)) return;
  const key = to.trim().toLowerCase();
  if (seen.has(key)) return;
  seen.add(key);
  list.push({ to: key, name: name.trim() || "there" });
}

async function reviewPartiesForProposal(sql: Sql, proposal: Proposal, property: Property) {
  const company = (
    await sql<Company>`select * from companies where id = ${proposal.company_id} limit 1`
  )[0];
  const files = await filesAtAddress(sql, property);
  const address = `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
  const file: ReviewParty[] = [];
  const shop: ReviewParty[] = [];
  const fileSeen = new Set<string>();
  const shopSeen = new Set<string>();
  for (const row of files) {
    addReviewParty(file, fileSeen, row.homeowner_email, row.homeowner_name || "there");
  }
  for (const row of files) {
    const offices = await sql<{ id: string; name: string; email: string | null }>`
      select pf.id, pf.name, pf.email
      from portfolios pf
      join portfolio_properties pp on pp.portfolio_id = pf.id
      where pp.property_id = ${row.id} and pf.paid_at is not null
    `;
    for (const office of offices) {
      addReviewParty(file, fileSeen, office.email, office.name || "the office");
      const members = await sql<{ email: string }>`
        select email from portfolio_members where portfolio_id = ${office.id}
      `;
      for (const member of members) {
        addReviewParty(file, fileSeen, member.email, office.name || "the office");
      }
    }
  }
  const shopOwners: ReviewParty[] = [];
  const ownerSeen = new Set<string>();
  if (company) {
    const reps = await salesRepsForProposal(sql, proposal);
    for (const rep of reps) {
      addReviewParty(shop, shopSeen, rep.email, rep.name);
    }
    if (shop.length === 0) {
      addReviewParty(shop, shopSeen, company.email, company.name);
    }
    const ownerMembers = await sql<{ email: string }>`
      select email from company_members where company_id = ${company.id} and role = ${"owner"}
    `;
    const ownerUser = await sql<{ email: string | null }>`
      select email from "user" where id = ${company.user_id} limit 1
    `;
    addReviewParty(shopOwners, ownerSeen, company.email, "Owner");
    addReviewParty(shopOwners, ownerSeen, ownerUser[0]?.email, "Owner");
    for (const member of ownerMembers) {
      addReviewParty(shopOwners, ownerSeen, member.email, "Owner");
    }
  }
  return {
    company: company ?? null,
    address,
    file,
    shop,
    shopOwners,
  };
}

async function notifyEstimateReview(
  sql: Sql,
  proposal: Proposal,
  reason: string,
  audience: "file" | "shop" | "all" | "owner",
  skip: string[] = [],
) {
  const property = (
    await sql<Property>`select * from properties where id = ${proposal.property_id} limit 1`
  )[0];
  if (!property) return { emailed: 0 };
  const parties = await reviewPartiesForProposal(sql, proposal, property);
  const origin = (process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(
    /\/+$/,
    "",
  );
  const skipSet = new Set(skip.map((email) => email.trim().toLowerCase()).filter(Boolean));
  const who = parties.company?.name || "PlanitService";
  const targets: { to: string; name: string; url: string }[] = [];
  const seenTo = new Set<string>();
  const pushTarget = (party: { to: string; name: string }, url: string) => {
    if (skipSet.has(party.to) || seenTo.has(party.to)) return;
    seenTo.add(party.to);
    targets.push({ ...party, url });
  };
  const shopUrl = `${origin}/p/${proposal.share_token}`;
  const fileUrl = `${origin}/p/${proposal.share_token}`;
  if (audience === "file" || audience === "all") {
    for (const party of parties.file) {
      pushTarget(party, fileUrl);
    }
  }
  if (audience === "shop" || audience === "all") {
    for (const party of parties.shop) {
      pushTarget(party, shopUrl);
    }
  }
  if (audience === "owner" || audience === "all") {
    for (const party of parties.shopOwners) {
      pushTarget(party, shopUrl);
    }
  }
  let emailed = 0;
  const { deliverEstimateReviewEmail } = await import("./mail");
  for (const target of targets) {
    try {
      await deliverEstimateReviewEmail({
        to: target.to,
        name: target.name,
        who,
        address: parties.address,
        title: proposal.title,
        reason,
        proposalUrl: target.url,
      });
      emailed += 1;
    } catch (err) {
      console.error("[mail] estimate review notify failed", err);
    }
  }
  return { emailed };
}

async function filesAtAddress(sql: Sql, property: Property): Promise<Property[]> {
  const zip5 = property.zip.trim().slice(0, 5);
  const rows = await sql<Property>`
    select * from properties p
    where left(trim(p.zip), 5) = ${zip5}
      and (
        p.id = ${property.id}
        or p.company_id = ${HOUSEHOLD_COMPANY}
        or exists (select 1 from portfolio_properties pp where pp.property_id = p.id)
      )
  `;
  const matched = rows.filter((row) => sameAddress(row, property));
  if (!matched.some((row) => row.id === property.id)) matched.push(property);
  return matched;
}

function paintFactKey(name: string) {
  if (/door/i.test(name)) return "front_door_paint";
  if (/trim/i.test(name)) {
    return /interior/i.test(name) ? "interior_trim_paint" : "exterior_trim_paint";
  }
  if (/body|clapboard|siding|wall/i.test(name)) {
    return /interior|room|hall|living|dining/i.test(name) ? "interior_paint_main" : "exterior_paint";
  }
  return null;
}

async function writeJobOnFile(
  sql: Sql,
  input: {
    companyId: string;
    propertyId: string;
    proposal: Proposal;
    items: ProposalItem[];
    completedAt: string;
  },
) {
  const existing = await sql<{ id: string }>`
    select id from jobs
    where property_id = ${input.propertyId} and proposal_id = ${input.proposal.id}
    limit 1
  `;
  if (existing[0]) return existing[0].id;

  const summary = input.items
    .slice(0, 4)
    .map((i) => i.name)
    .join(". ");
  const jobId = crypto.randomUUID();
  await sql`
    insert into jobs (id, company_id, property_id, proposal_id, title, summary, completed_at)
    values (
      ${jobId}, ${input.companyId}, ${input.propertyId}, ${input.proposal.id},
      ${input.proposal.title}, ${summary}, ${input.completedAt}::date
    )
    on conflict do nothing
  `;
  const written = await sql<{ id: string }>`
    select id from jobs
    where property_id = ${input.propertyId} and proposal_id = ${input.proposal.id}
    limit 1
  `;
  const resolvedId = written[0]?.id ?? jobId;
  if (resolvedId !== jobId) return resolvedId;
  for (const item of input.items) {
    const kind = item.color ? "paint_color" : item.manufacturer ? "product" : "note";
    const years = item.warranty_years == null ? null : num(item.warranty_years);
    let expires: string | null = null;
    if (years && years > 0) {
      const d = new Date(`${input.completedAt}T12:00:00`);
      if (Number.isNaN(d.getTime())) d.setTime(Date.now());
      d.setFullYear(d.getFullYear() + years);
      expires = d.toISOString().slice(0, 10);
    }
    await sql`
      insert into job_specs (
        id, job_id, kind, label, value, location_note, manufacturer, product_name,
        warranty_years, warranty_terms, warranty_expires
      ) values (
        ${crypto.randomUUID()}, ${jobId}, ${kind}, ${item.name},
        ${item.color || item.product_name || item.name},
        ${item.location_note}, ${item.manufacturer}, ${item.product_name},
        ${years}, ${item.warranty_terms}, ${expires}
      )
    `;
    if (item.color && kind === "paint_color") {
      const key = paintFactKey(item.name);
      if (key) {
        const value = [item.sku, item.color, item.manufacturer, item.product_name]
          .filter(Boolean)
          .join(" · ");
        await sql`
          insert into property_facts (id, property_id, field_key, value, source)
          values (${crypto.randomUUID()}, ${input.propertyId}, ${key}, ${value}, ${"contractor"})
          on conflict (property_id, field_key)
          do update set value = excluded.value, source = excluded.source, updated_at = now()
        `;
      }
    }
  }
  return jobId;
}

/** Accepted quote writes the job line onto every File at that address. */
async function writeAcceptedWorkToFiles(sql: Sql, proposal: Proposal) {
  const propertyRows = await sql<Property>`
    select * from properties where id = ${proposal.property_id} limit 1
  `;
  const property = propertyRows[0];
  if (!property) return;
  const items = await sql<ProposalItem>`
    select * from proposal_items
    where proposal_id = ${proposal.id} and included = true
    order by sort_order
  `;
  if (items.length === 0) return;
  // accepted_at is timestamptz; pg / PGLite return it as a Date, not a string.
  const acceptedAt: unknown = proposal.accepted_at;
  const completedAt = (
    acceptedAt instanceof Date
      ? acceptedAt.toISOString()
      : acceptedAt
        ? String(acceptedAt)
        : new Date().toISOString()
  ).slice(0, 10);
  const files = await filesAtAddress(sql, property);
  for (const file of files) {
    await writeJobOnFile(sql, {
      companyId: proposal.company_id,
      propertyId: file.id,
      proposal,
      items,
      completedAt,
    });
  }
}

function collapseSameAddress<T extends {
  address_line: string;
  zip: string;
  fact_count: number;
  photo_count: number;
  job_count: number;
  is_primary_residence?: boolean;
  plan?: PropertyPlan | null;
}>(houses: T[]): T[] {
  const by = new Map<string, T>();
  for (const house of houses) {
    const key = addressKey(house.address_line, house.zip);
    const prev = by.get(key);
    if (!prev) {
      by.set(key, house);
      continue;
    }
    const score = (h: T) =>
      (h.is_primary_residence ? 1000 : 0) + h.fact_count + h.photo_count + h.job_count;
    const keep = score(house) > score(prev) ? house : prev;
    const standard = [house.plan, prev.plan].find((pl) => pl?.tier === "standard");
    if (standard) keep.plan = standard;
    else if (!keep.plan) keep.plan = house.plan ?? prev.plan ?? null;
    keep.is_primary_residence = Boolean(house.is_primary_residence || prev.is_primary_residence);
    by.set(key, keep);
  }
  return [...by.values()].sort((a, b) => Number(Boolean(b.is_primary_residence)) - Number(Boolean(a.is_primary_residence)));
}

type AccountHouseRow = {
  id: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  cadence: string | null;
  tier: string | null;
  status: string | null;
  renewsOn: string | null;
  isPrimaryResidence: boolean;
};

function accountHouseKey(house: { address: string }) {
  return normalizeStreetKey(house.address);
}

function accountHouseRank(house: { tier: string | null; status: string | null }) {
  const paid = house.tier ? 2 : 0;
  const live =
    house.status === "active" ||
    house.status === "paid" ||
    house.status === "trialing" ||
    house.status === "complimentary"
      ? 1
      : 0;
  return paid + live;
}

function renewsAt(iso: string | null) {
  if (!iso) return Number.MAX_SAFE_INTEGER;
  const t = Date.parse(`${String(iso).slice(0, 10)}T12:00:00`);
  return Number.isNaN(t) ? Number.MAX_SAFE_INTEGER : t;
}

function preferAccountHouse(a: AccountHouseRow, b: AccountHouseRow) {
  if (a.isPrimaryResidence !== b.isPrimaryResidence) return a.isPrimaryResidence ? a : b;
  const ra = accountHouseRank(a);
  const rb = accountHouseRank(b);
  if (rb !== ra) return rb > ra ? b : a;
  const da = renewsAt(a.renewsOn);
  const db = renewsAt(b.renewsOn);
  if (db !== da) return db < da ? b : a;
  return a;
}

function collapseAccountHouses(houses: AccountHouseRow[]): AccountHouseRow[] {
  const by = new Map<string, AccountHouseRow>();
  for (const house of houses) {
    const key = accountHouseKey(house);
    const prev = by.get(key);
    if (!prev) {
      by.set(key, house);
      continue;
    }
    const keep = preferAccountHouse(prev, house);
    keep.isPrimaryResidence = prev.isPrimaryResidence || house.isPrimaryResidence;
    by.set(key, keep);
  }
  return [...by.values()].sort((a, b) => Number(b.isPrimaryResidence) - Number(a.isPrimaryResidence));
}

async function loadHouse(sql: Sql, property: Property): Promise<HouseFile> {
  const companyRows = await sql<Company>`select * from companies where id = ${property.company_id}`;
  const company = companyRows[0]!;
  const facts = await sql<PropertyFact>`
    select * from property_facts where property_id = ${property.id} order by field_key
  `;
  const photos = await sql<PropertyPhoto>`
    select * from property_photos where property_id = ${property.id} order by created_at desc
  `;
  const jobs = await sql<Job>`
    select * from jobs where property_id = ${property.id} order by completed_at desc
  `;
  const specs = await sql<JobSpec>`
    select s.* from job_specs s
    join jobs j on j.id = s.job_id
    where j.property_id = ${property.id}
    order by s.label
  `;
  const specsByJob = new Map<string, JobSpec[]>();
  for (const s of specs) {
    const list = specsByJob.get(s.job_id) ?? [];
    list.push({
      ...s,
      warranty_years: s.warranty_years == null ? null : num(s.warranty_years),
    });
    specsByJob.set(s.job_id, list);
  }
  // Status only (no notes/assignee): PM + homeowner read it on the File.
  const woRows = await sql<{ proposal_id: string; number: number; status: string; start_date: string | null; end_date: string | null }>`
    select w.proposal_id, w.number, w.status, w.start_date, w.end_date
    from work_orders w
    where w.proposal_id in (
      select j.proposal_id from jobs j where j.property_id = ${property.id} and j.proposal_id is not null
    )
  `;
  const woByProposal = new Map(woRows.map((w) => [w.proposal_id, w]));
  const jobsWith: JobWithSpecs[] = jobs.map((j) => {
    const w = j.proposal_id ? woByProposal.get(j.proposal_id) : undefined;
    return {
      ...j,
      specs: specsByJob.get(j.id) ?? [],
      work_order: w
        ? {
            number: num(w.number),
            status: w.status as WorkOrderPublicStatusLite["status"],
            start_date: w.start_date ? String(w.start_date).slice(0, 10) : null,
            end_date: w.end_date ? String(w.end_date).slice(0, 10) : null,
          }
        : null,
    };
  });
  const warranties = await loadWarranties(sql, property.id);
  const proposals = await sql<ProposalListRow>`
    select pr.*, p.address_line, p.homeowner_name,
      t.name as template_name, t.trade as template_trade
    from proposals pr
    join properties p on p.id = pr.property_id
    left join templates t on t.id = pr.template_id
    where pr.property_id = ${property.id}
    order by pr.created_at desc
  `;
  return {
    property,
    company: publicCompany(asCompany(company)),
    facts,
    photos,
    jobs: jobsWith,
    proposals,
    warranties,
    filledCount: facts.length,
    totalCount: FIELD_CATALOG.length,
  };
}

async function loadWarranties(sql: Sql, propertyId: string): Promise<WarrantyRecord[]> {
  try {
    const rows = await sql<WarrantyRecord>`
      select * from property_warranties
      where property_id = ${propertyId}
      order by updated_at desc
    `;
    return rows.map(asWarranty);
  } catch {
    return [];
  }
}

function asWarranty(row: WarrantyRecord): WarrantyRecord {
  return {
    ...row,
    warranty_years: row.warranty_years == null ? null : num(row.warranty_years),
    registered: asBool(row.registered),
  };
}

function snapshotFromItems(proposal: Proposal, items: ProposalItem[]) {
  const included = items.filter((i) => i.included);
  return JSON.stringify({
    title: proposal.title,
    coverNote: proposal.cover_note,
    items: items.map((i) => ({
      name: i.name,
      description: i.description,
      qty: i.qty,
      unit: i.unit,
      unit_price: i.unit_price,
      included: i.included,
      optional: i.optional,
      manufacturer: i.manufacturer,
      product_name: i.product_name,
      sku: i.sku,
      color: i.color,
      warranty_years: i.warranty_years,
      warranty_terms: i.warranty_terms,
      option_id: i.option_id ?? null,
    })),
    total: included.reduce((sum, i) => sum + i.qty * i.unit_price, 0),
  });
}

async function recordProposalEvent(
  sql: Sql,
  proposalId: string,
  kind: ProposalEvent["kind"],
  detail?: string | null,
  sendId?: string | null,
) {
  try {
    await sql`
      insert into proposal_events (id, proposal_id, send_id, kind, detail)
      values (${crypto.randomUUID()}, ${proposalId}, ${sendId ?? null}, ${kind}, ${detail ?? null})
    `;
  } catch (err) {
    console.error("[proposal] event insert failed", err);
  }
}

async function stampProposalSend(
  sql: Sql,
  send: { id: string; proposal_id: string },
  patch: { deliveredAt?: string; openedAt?: string; bouncedAt?: string },
) {
  if (patch.deliveredAt) {
    await sql`
      update proposal_sends
      set delivered_at = coalesce(delivered_at, ${patch.deliveredAt}::timestamptz)
      where id = ${send.id}
    `;
    const seen = await sql<{ id: string }>`
      select id from proposal_events
      where send_id = ${send.id} and kind = ${"delivered"}
      limit 1
    `;
    if (!seen[0]) await recordProposalEvent(sql, send.proposal_id, "delivered", null, send.id);
  }
  if (patch.openedAt) {
    await sql`
      update proposal_sends
      set opened_at = coalesce(opened_at, ${patch.openedAt}::timestamptz)
      where id = ${send.id}
    `;
    const seen = await sql<{ id: string }>`
      select id from proposal_events
      where send_id = ${send.id} and kind = ${"opened"}
      limit 1
    `;
    if (!seen[0]) await recordProposalEvent(sql, send.proposal_id, "opened", null, send.id);
  }
  if (patch.bouncedAt) {
    await sql`
      update proposal_sends
      set bounced_at = coalesce(bounced_at, ${patch.bouncedAt}::timestamptz)
      where id = ${send.id}
    `;
    const seen = await sql<{ id: string }>`
      select id from proposal_events
      where send_id = ${send.id} and kind = ${"bounced"}
      limit 1
    `;
    if (!seen[0]) await recordProposalEvent(sql, send.proposal_id, "bounced", null, send.id);
  }
}

async function syncProposalDeliveryFromResend(
  sql: Sql,
  proposal: Proposal,
  property: Property,
  companyName: string,
) {
  if (!proposal.sent_at) return;
  try {
    const { findCustomerEstimateEmail, deliveryFromLastEvent } = await import("@/lib/auth/mail.server");
    const sends = await sql<ProposalSend>`
      select * from proposal_sends where proposal_id = ${proposal.id} order by created_at desc limit 1
    `;
    const lastSend = sends[0] ?? null;
    if (lastSend?.delivered_at && lastSend.opened_at && lastSend.html) return;
    const address = `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
    const subject = lastSend?.subject || estimateEmailSubject(companyName, address);
    const to = lastSend?.to_email || property.homeowner_email;
    if (!to) return;
    const email = await findCustomerEstimateEmail({
      resendId: lastSend?.resend_id,
      to,
      subject,
    });
    if (!email) return;
    let send = lastSend;
    if (!send) {
      const id = crypto.randomUUID();
      const created = email.created_at || proposal.sent_at || new Date().toISOString();
      await sql`
        insert into proposal_sends (
          id, proposal_id, to_email, subject, html, body_text, snapshot_json, resend_id, created_at
        ) values (
          ${id}, ${proposal.id}, ${to}, ${email.subject || subject}, ${email.html || ""},
          ${email.text || ""}, ${"{}"}, ${email.id}, ${created}::timestamptz
        )
      `;
      send = { id, proposal_id: proposal.id } as ProposalSend;
      await recordProposalEvent(sql, proposal.id, "sent", to, id);
    } else {
      if (!send.resend_id) {
        await sql`update proposal_sends set resend_id = ${email.id} where id = ${send.id}`;
      }
      if (!send.html && email.html) {
        await sql`
          update proposal_sends
          set html = ${email.html}, body_text = coalesce(nullif(body_text, ''), ${email.text || ""})
          where id = ${send.id}
        `;
      }
    }
    const at = email.created_at || new Date().toISOString();
    await stampProposalSend(sql, send, deliveryFromLastEvent(email.last_event, at));
  } catch (err) {
    console.error("[proposal] Resend delivery sync failed", err);
  }
}

async function recordProposalSend(
  sql: Sql,
  proposal: Proposal,
  items: ProposalItem[],
  letter: { to: string; subject: string; html: string; text: string; resendId: string | null },
) {
  const id = crypto.randomUUID();
  try {
    await sql`
      insert into proposal_sends (
        id, proposal_id, to_email, subject, html, body_text, snapshot_json, resend_id
      ) values (
        ${id}, ${proposal.id}, ${letter.to}, ${letter.subject}, ${letter.html}, ${letter.text},
        ${snapshotFromItems(proposal, items)}, ${letter.resendId}
      )
    `;
    await recordProposalEvent(sql, proposal.id, "sent", letter.to, id);
  } catch (err) {
    console.error("[proposal] send snapshot failed", err);
  }
}

async function shopUserOwnsProposal(
  sql: Sql,
  companyId: string,
  user: { id: string; email: string | null } | null,
) {
  if (!user) return false;
  const email = user.email?.trim().toLowerCase() ?? "";
  const member = await sql<{ id: string }>`
    select id from company_members
    where company_id = ${companyId}
      and (user_id = ${user.id} or (${email} <> '' and lower(email) = ${email}))
    limit 1
  `;
  if (member[0]) return true;
  const owner = await sql<{ user_id: string }>`
    select user_id from companies where id = ${companyId} limit 1
  `;
  return owner[0]?.user_id === user.id;
}

async function recordEstimateView(sql: Sql, proposal: Proposal) {
  try {
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const user = await getSessionUser();
    if (await shopUserOwnsProposal(sql, proposal.company_id, user)) return;
    const seen = await sql<{ id: string }>`
      select id from proposal_events
      where proposal_id = ${proposal.id} and kind = ${"viewed"}
      limit 1
    `;
    if (seen[0]) return;
    await recordProposalEvent(sql, proposal.id, "viewed", "Opened the estimate");
  } catch (err) {
    console.error("[proposal] view record failed", err);
  }
}

function earliest(...values: (string | null | undefined)[]) {
  const dates = values.filter((v): v is string => Boolean(v)).sort();
  return dates[0] ?? null;
}

async function loadProposalDelivery(
  sql: Sql,
  proposal: Proposal,
  messages: ProposalMessage[],
  items: ProposalItem[],
): Promise<ProposalDelivery> {
  const empty: ProposalDelivery = {
    lastSend: null,
    events: [],
    sentAt: proposal.sent_at,
    deliveredAt: null,
    emailOpenedAt: null,
    viewedAt: null,
    respondedAt: null,
    acceptedAt: proposal.accepted_at,
    bouncedAt: null,
  };
  try {
    const sends = await sql<ProposalSend>`
      select * from proposal_sends where proposal_id = ${proposal.id} order by created_at desc limit 1
    `;
    const events = await sql<ProposalEvent>`
      select * from proposal_events where proposal_id = ${proposal.id} order by created_at
    `;
    const lastSend = sends[0] ?? null;
    const homeownerNote = messages.find((m) => m.author_role === "homeowner")?.created_at;
    const lineNote = items.find((i) => i.homeowner_note)?.homeowner_note ? proposal.sent_at : null;
    const noted = events.find((e) => e.kind === "noted")?.created_at;
    return {
      lastSend,
      events,
      sentAt: lastSend?.created_at ?? proposal.sent_at,
      deliveredAt: lastSend?.delivered_at ?? events.find((e) => e.kind === "delivered")?.created_at ?? null,
      emailOpenedAt: lastSend?.opened_at ?? events.find((e) => e.kind === "opened")?.created_at ?? null,
      viewedAt: events.find((e) => e.kind === "viewed")?.created_at ?? null,
      respondedAt: earliest(noted, homeownerNote, lineNote),
      acceptedAt: proposal.accepted_at ?? events.find((e) => e.kind === "accepted")?.created_at ?? null,
      bouncedAt: lastSend?.bounced_at ?? events.find((e) => e.kind === "bounced")?.created_at ?? null,
    };
  } catch (err) {
    console.error("[proposal] delivery load failed", err);
    return empty;
  }
}

async function loadProposal(sql: Sql, proposal: Proposal): Promise<ProposalBundle> {
  const items = await sql<ProposalItem>`
    select * from proposal_items where proposal_id = ${proposal.id} order by sort_order
  `;
  const messages = await sql<ProposalMessage>`
    select * from proposal_messages where proposal_id = ${proposal.id} order by created_at
  `;
  const propertyRows = await sql<Property>`select * from properties where id = ${proposal.property_id}`;
  const companyRows = await sql<Company>`select * from companies where id = ${proposal.company_id}`;
  const property = propertyRows[0]!;
  const company = companyRows[0]!;
  const house = await loadHouse(sql, property);
  const hydrated = items.map((i) =>
    hydrateItem({ ...i, included: Boolean(i.included), optional: Boolean(i.optional) }),
  );
  return {
    proposal,
    items: hydrated,
    messages,
    property,
    company: publicCompany(asCompany(company)),
    house,
    salesRep: await salesRepForProposal(sql, proposal),
    salesReps: await salesRepsForProposal(sql, proposal),
    delivery: await loadProposalDelivery(sql, proposal, messages, hydrated),
    workOrderStatus: await workOrderStatusForProposal(sql, proposal.id),
    customerNotes: await loadCustomerNotes(sql, proposal.id),
  };
}

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    await ensureDemoPending(sql, company.id);
    const properties = await sql<PropertyListRow>`
      select p.*,
        (select count(*)::int from property_facts f where f.property_id = p.id) as fact_count,
        (select count(*)::int from property_photos ph where ph.property_id = p.id) as photo_count,
        (select count(*)::int from jobs j where j.property_id = p.id) as job_count,
        (select count(*)::int from proposals pr where pr.property_id = p.id and pr.status in ('draft','pending','sent','revised')) as open_proposal_count,
        (select ph.src from property_photos ph where ph.property_id = p.id and ph.category not like 'line:%' order by case when ph.category = 'exterior' then 0 else 1 end, ph.created_at desc limit 1) as cover_src,
        (select j.title from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_title,
        (select j.completed_at from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_at
      from properties p
      where p.company_id = ${company.id}
      order by p.created_at desc
    `;
    const proposals = await sql<ProposalListRow>`
      select pr.*, p.address_line, p.homeowner_name
      from proposals pr
      join properties p on p.id = pr.property_id
      where pr.company_id = ${company.id}
      order by pr.created_at desc
      limit 12
    `;
    const templates = await sql<{ c: number }>`select count(*)::int as c from templates where company_id is null`;
    const pending = await sql<ProposalListRow>`
      select pr.*, p.address_line, p.homeowner_name
      from proposals pr
      join properties p on p.id = pr.property_id
      where pr.company_id = ${company.id} and pr.status = ${"pending"}
      order by pr.created_at desc
    `;
    const houses = properties.map(listRowFromCounts);
    const namedInvites = await namedWorkForShop(sql, company, session?.email);
    const schedule = await shopScheduleFor(sql, company.id);
    const { listShopBookings } = await import("./booking");
    const bookings = await listShopBookings(company.id, company.email);
    const sales = await sql<{ c: number }>`
      select count(*)::int as c from company_members where company_id = ${company.id} and role = ${"sales"}
    `;
    await foldMergedTrades(sql, company);
    return {
      company,
      role,
      pending,
      properties: houses,
      clients: clientsFromHouses(houses),
      proposals,
      namedInvites,
      schedule,
      bookings,
      templateCount: num(templates[0]?.c),
      salesAssigned: num(sales[0]?.c),
      salesSeats: num(company.extra_seats),
    };
  });

export const getPublicBookingSlots = createServerFn({ method: "GET" })
  .validator((slug: string) => slug)
  .handler(async ({ data: slug }) => {
    const { listOpenSlots } = await import("./booking");
    return listOpenSlots(slug);
  });

export const bookPublicSlot = createServerFn({ method: "POST" })
  .validator(
    (input: {
      slug: string;
      start: string;
      service: string;
      name: string;
      email: string;
      phone?: string;
      address?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    const { bookSlot } = await import("./booking");
    return bookSlot({ ...data, source: "web" });
  });

export const startPublicProject = createServerFn({ method: "POST" })
  .middleware([optionalAuthMiddleware])
  .validator(
    (input: {
      slug: string;
      name: string;
      /** Optional when a callback phone is given. */
      email?: string;
      phone?: string;
      addressLine: string;
      city?: string;
      state?: string;
      zip?: string;
      /** Optional: blank means "not sure" and uses the shop's default category. */
      workId?: string;
      takeoff?: Record<string, string>;
      /** The customer's free-text note. Always kept, even when the measurements are skipped. */
      note?: string;
    }) => input,
  )
  .handler(async ({ data, context }) => {
    const { openProjectLead } = await import("./booking");
    return openProjectLead({ ...data, source: "web", userId: context.userId });
  });

export const moveShopBooking = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { bookingId: string; start: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const { moveBooking } = await import("./booking");
    return moveBooking({ companyId: company.id, bookingId: data.bookingId, start: data.start });
  });

export const cancelShopBooking = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { bookingId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const { cancelBooking } = await import("./booking");
    return cancelBooking(company.id, data.bookingId, company.email);
  });

export const listShopIndex = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const properties = await sql<PropertyListRow>`
      select p.*,
        (select count(*)::int from property_facts f where f.property_id = p.id) as fact_count,
        (select count(*)::int from property_photos ph where ph.property_id = p.id) as photo_count,
        (select count(*)::int from jobs j where j.property_id = p.id) as job_count,
        (select count(*)::int from proposals pr where pr.property_id = p.id and pr.status in ('draft','pending','sent','revised')) as open_proposal_count,
        (select ph.src from property_photos ph where ph.property_id = p.id and ph.category not like 'line:%' order by case when ph.category = 'exterior' then 0 else 1 end, ph.created_at desc limit 1) as cover_src,
        (select j.title from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_title,
        (select j.completed_at from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_at
      from properties p
      where p.company_id = ${company.id}
      order by p.address_line
    `;
    const houses = properties.map(listRowFromCounts);
    const proposalRows = await sql<{
      id: string;
      title: string;
      status: string;
      created_at: string;
      accepted_at: string | null;
      property_id: string;
      address_line: string;
      city: string;
      state: string;
      zip: string;
      homeowner_name: string;
      homeowner_email: string;
      homeowner_phone: string | null;
      property_type: string | null;
      organization_name: string | null;
    }>`
      select pr.id, pr.title, pr.status, pr.created_at, pr.accepted_at, pr.property_id,
        p.address_line, p.city, p.state, p.zip, p.homeowner_name, p.homeowner_email, p.homeowner_phone,
        p.property_type, p.organization_name
      from proposals pr
      join properties p on p.id = pr.property_id
      where pr.company_id = ${company.id}
        and pr.status != ${"completed"}
        and not exists (select 1 from jobs j where j.proposal_id = pr.id)
      order by pr.created_at desc
    `;
    const jobRows = await sql<{
      id: string;
      title: string;
      summary: string | null;
      completed_at: string;
      created_at: string;
      property_id: string;
      proposal_id: string | null;
      address_line: string;
      city: string;
      state: string;
      zip: string;
      homeowner_name: string;
      homeowner_email: string;
      homeowner_phone: string | null;
      property_type: string | null;
      organization_name: string | null;
    }>`
      select j.id, j.title, j.summary, j.completed_at, j.created_at, j.property_id, j.proposal_id,
        p.address_line, p.city, p.state, p.zip, p.homeowner_name, p.homeowner_email, p.homeowner_phone,
        p.property_type, p.organization_name
      from jobs j
      join properties p on p.id = j.property_id
      where j.company_id = ${company.id} and p.company_id = ${company.id}
      order by j.completed_at desc
    `;
    // Work order state per job, so a reopened (warranty / go-back) job can stay in
    // Open jobs after its month has been filed. Separate query: one row per
    // proposal even when a service rider has several visit work orders (a visit
    // that is reopened right now wins). Before migration 0068 this is skipped.
    const woState = new Map<string, { status: string; reopened_at: string | Date | null }>();
    try {
      const woRows = await sql<{ proposal_id: string; status: string; reopened_at: string | Date | null }>`
        select distinct on (w.proposal_id) w.proposal_id, w.status, w.reopened_at
        from work_orders w
        where w.company_id = ${company.id}
        order by w.proposal_id,
          (w.reopened_at is not null and w.status not in ('complete', 'cancelled')) desc,
          w.created_at
      `;
      for (const w of woRows) woState.set(w.proposal_id, { status: w.status, reopened_at: w.reopened_at });
    } catch (err) {
      if ((err as { code?: string } | null)?.code !== "42703") throw err;
    }
    const openWork: ShopWorkRow[] = proposalRows.map((row) => ({
      id: row.id,
      kind: "proposal",
      title: row.title,
      status: row.status,
      summary: null,
      property_id: row.property_id,
      proposal_id: row.id,
      invite_token: null,
      address_line: row.address_line,
      city: row.city,
      state: row.state,
      zip: row.zip,
      homeowner_name: row.homeowner_name,
      homeowner_email: row.homeowner_email,
      homeowner_phone: row.homeowner_phone,
      property_type: row.property_type === "commercial" ? "commercial" : "residential",
      organization_name: row.organization_name ?? null,
      created_at: row.created_at,
      completed_at: row.accepted_at,
    }));
    const namedInvites = await namedWorkForShop(sql, company, session?.email);
    const completedWork: ShopWorkRow[] = jobRows.map((row) => ({
      id: row.id,
      kind: "job",
      title: row.title,
      status: "completed",
      summary: row.summary,
      property_id: row.property_id,
      proposal_id: row.proposal_id,
      invite_token: null,
      address_line: row.address_line,
      city: row.city,
      state: row.state,
      zip: row.zip,
      homeowner_name: row.homeowner_name,
      homeowner_email: row.homeowner_email,
      homeowner_phone: row.homeowner_phone,
      property_type: row.property_type === "commercial" ? "commercial" : "residential",
      organization_name: row.organization_name ?? null,
      created_at: row.created_at,
      completed_at: row.completed_at,
      work_order_status: (row.proposal_id && woState.get(row.proposal_id)?.status) || null,
      work_order_reopened_at: (() => {
        const at = row.proposal_id ? woState.get(row.proposal_id)?.reopened_at : null;
        return at ? new Date(at).toISOString() : null;
      })(),
    }));
    const work = [...namedInvites, ...openWork, ...completedWork];
    const clients = clientsFromHouses(houses);
    return { role, houses, work, clients };
  });

export const sendRepeatServiceCampaign = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      propertyIds: string[];
      repeatWorkId: string;
      extraWorkIds?: string[];
      note?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the shop owner can send this campaign.");
    const offered = workTypesFor(company.trades);
    if (!offered.length) {
      throw new Error("Pick the categories this shop offers in settings first. Campaigns only cover paid work.");
    }
    const repeat = offered.find((w) => w.id === data.repeatWorkId.trim());
    if (!repeat) throw new Error("Repeat service has to be a category this shop pays for.");
    const extraWork = (data.extraWorkIds ?? [])
      .map((id) => offered.find((w) => w.id === id.trim()))
      .filter((w): w is NonNullable<typeof w> => Boolean(w && w.id !== repeat.id))
      .slice(0, 8)
      .map((w) => w.name);
    const ids = [...new Set(data.propertyIds)].slice(0, 40);
    if (!ids.length) throw new Error("Pick at least one past customer.");
    const repeatWork = repeat.name;
    const note = data.note?.trim() ?? "";
    const { deliverRepeatServiceEmail } = await import("./mail");
    let emailed = 0;
    let skipped = 0;
    for (const propertyId of ids) {
      const rows = await sql<Property>`
        select * from properties where id = ${propertyId} and company_id = ${company.id} limit 1
      `;
      const property = rows[0];
      if (!property) {
        skipped += 1;
        continue;
      }
      const to = property.homeowner_email.trim();
      if (!isMail(to)) {
        skipped += 1;
        continue;
      }
      const last = await sql<{ title: string }>`
        select title from jobs where property_id = ${property.id} and company_id = ${company.id}
        order by completed_at desc limit 1
      `;
      const lastWork = last[0]?.title ?? "";
      const address = `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
      await deliverRepeatServiceEmail({
        to,
        name: property.homeowner_name,
        company: company.name,
        address,
        lastWork,
        repeatWork,
        extraWork,
        note,
        fileUrl: `${(process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(/\/+$/, "")}/invite/${property.invite_token}`,
        homeUrl: `${(process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(/\/+$/, "")}/homeowner`,
        projectUrl: company.slug
          ? `${(process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(/\/+$/, "")}/s/${company.slug}/project`
          : undefined,
      });
      emailed += 1;
    }
    return { emailed, skipped };
  });

async function shopMailbox(sql: Sql, company: Company, sessionEmail?: string | null) {
  const members = await sql<{ email: string }>`
    select email from company_members where company_id = ${company.id}
  `;
  return [
    ...new Set(
      [
        sessionEmail?.trim().toLowerCase() ?? "",
        (company.email || "").trim().toLowerCase(),
        ...members.map((m) => m.email.trim().toLowerCase()),
      ].filter(Boolean),
    ),
  ];
}

function shopCanOpenInvite(inviteEmail: string, mailbox: string[]) {
  return mailbox.includes(inviteEmail.trim().toLowerCase());
}

async function namedWorkForShop(
  sql: Sql,
  company: Company,
  sessionEmail?: string | null,
): Promise<ShopWorkRow[]> {
  const mailbox = await shopMailbox(sql, company, sessionEmail);
  if (mailbox.length === 0) return [];
  const seen = new Set<string>();
  const rows: ShopWorkRow[] = [];
  for (const email of mailbox) {
    const part = await sql<
      FileWorkInvite & {
        address_line: string;
        city: string;
        state: string;
        zip: string;
        homeowner_name: string;
        homeowner_email: string;
        homeowner_phone: string | null;
        property_type: string | null;
        organization_name: string | null;
      }
    >`
      select i.*, p.address_line, p.city, p.state, p.zip,
        p.homeowner_name, p.homeowner_email, p.homeowner_phone,
        p.property_type, p.organization_name
      from file_work_invites i
      join properties p on p.id = i.property_id
      where i.status = ${"open"} and lower(i.shop_email) = ${email}
      order by i.created_at desc
    `;
    for (const row of part) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      rows.push({
        id: row.id,
        kind: "invite",
        title: row.title,
        status: "open",
        summary: row.body,
        property_id: row.property_id,
        proposal_id: null,
        invite_token: row.share_token,
        address_line: row.address_line,
        city: row.city,
        state: row.state,
        zip: row.zip,
        homeowner_name: row.homeowner_name,
        homeowner_email: row.homeowner_email,
        homeowner_phone: row.homeowner_phone,
        property_type: row.property_type === "commercial" ? "commercial" : "residential",
        organization_name: row.organization_name ?? null,
        created_at: row.created_at,
        completed_at: null,
      });
    }
  }
  rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  return rows;
}

function clientsFromHouses(houses: PropertyListRow[]): ShopClientRow[] {
  const map = new Map<string, ShopClientRow>();
  for (const house of houses) {
    const email = house.homeowner_email.trim().toLowerCase();
    const key = email || `name:${house.homeowner_name.trim().toLowerCase() || house.id}`;
    const existing = map.get(key);
    const place = {
      id: house.id,
      address_line: house.address_line,
      city: house.city,
      state: house.state,
      zip: house.zip,
      invite_token: house.invite_token,
      property_type: house.property_type === "commercial" ? "commercial" : "residential",
      organization_name: house.organization_name ?? null,
    };
    if (!existing) {
      map.set(key, {
        key,
        name: house.homeowner_name.trim() || "Unnamed client",
        email: house.homeowner_email.trim(),
        phone: house.homeowner_phone,
        houseCount: 1,
        jobCount: house.job_count,
        openCount: house.open_proposal_count,
        houses: [place],
        commercial: place.property_type === "commercial",
        organization_name: place.property_type === "commercial" ? place.organization_name : null,
      });
      continue;
    }
    existing.houses.push(place);
    if (place.property_type === "commercial") {
      existing.commercial = true;
      if (!existing.organization_name) existing.organization_name = place.organization_name;
    }
    existing.houseCount += 1;
    existing.jobCount += house.job_count;
    existing.openCount += house.open_proposal_count;
    if (!existing.phone && house.homeowner_phone) existing.phone = house.homeowner_phone;
    if (!existing.email && house.homeowner_email.trim()) existing.email = house.homeowner_email.trim();
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export const updateCompany = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      name: string;
      trade: string;
      phone: string;
      email: string;
      logo_src?: string | null;
      trade_logos?: Record<string, string> | null;
      agreement?: string | null;
      terms?: string | null;
      trades?: string | null;
      payment_terms?: string | null;
      payment_link?: string | null;
      paint_payment_link?: string | null;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can change shop settings.");
    // Validate before any write (AC 6.3): new or edited links must be https;
    // an unchanged stored link (even http) is kept exactly as stored.
    const paymentLink =
      data.payment_link === undefined ? company.payment_link : acceptPaymentLink(data.payment_link, [company.payment_link], "Payment link 1");
    const paintPaymentLink =
      data.paint_payment_link === undefined
        ? company.paint_payment_link
        : acceptPaymentLink(data.paint_payment_link, [company.paint_payment_link], "Payment link 2");
    const name = data.name.trim() || company.name;
    let nextSlug = company.slug;
    if (name !== company.name || !company.slug) {
      const root = shopSlugFromName(name);
      let candidate = root;
      for (let i = 1; i < 20; i++) {
        const taken = await sql<{ id: string }>`
          select id from companies where slug = ${candidate} and id <> ${company.id} limit 1
        `;
        const aliased = await sql<{ company_id: string }>`
          select company_id from shop_slug_aliases
          where slug = ${candidate} and company_id <> ${company.id}
          limit 1
        `;
        if (!taken[0] && !aliased[0]) break;
        candidate = `${root}-${i + 1}`;
      }
      nextSlug = candidate;
    }
    if (company.slug && nextSlug && company.slug !== nextSlug) {
      await sql`
        insert into shop_slug_aliases (slug, company_id)
        values (${company.slug}, ${company.id})
        on conflict (slug) do update set company_id = excluded.company_id
      `;
    }
    const nextTrades = data.trades === undefined ? company.trades : parseTradeTokens(data.trades).join(",");
    const offered = new Set(parseTradeTokens(nextTrades));
    let nextLogos = company.trade_logos;
    if (data.trade_logos !== undefined) {
      const kept: Record<string, string> = {};
      for (const [id, src] of Object.entries(data.trade_logos ?? {})) {
        const canonical = canonicalTradeId(id);
        if (offered.has(canonical) && !kept[canonical]) kept[canonical] = src;
      }
      nextLogos = serializeTradeLogos(kept);
    } else if (data.trades !== undefined) {
      const kept: Record<string, string> = {};
      for (const [id, src] of Object.entries(parseTradeLogos(company.trade_logos))) {
        const canonical = canonicalTradeId(id);
        if (offered.has(canonical) && !kept[canonical]) kept[canonical] = src;
      }
      nextLogos = serializeTradeLogos(kept);
    }
    await sql`
      update companies
      set name = ${name},
          trade = ${data.trade.trim() || "general"},
          phone = ${data.phone.trim() || null},
          email = ${data.email.trim() || company.email},
          logo_src = ${data.logo_src === undefined ? company.logo_src : data.logo_src},
          trade_logos = ${nextLogos},
          agreement = ${data.agreement === undefined ? company.agreement : data.agreement},
          terms = ${data.terms === undefined ? company.terms : data.terms},
          trades = ${nextTrades},
          slug = ${nextSlug},
          payment_terms = ${data.payment_terms === undefined ? company.payment_terms : (data.payment_terms ?? "").trim().slice(0, 80) || null},
          payment_link = ${paymentLink},
          paint_payment_link = ${paintPaymentLink}
      where id = ${company.id}
    `;
    if (data.trades !== undefined) {
      const { syncShopCategoryQuantity } = await import("@/lib/housefile/stripe-shop.server");
      await syncShopCategoryQuantity(company.stripe_subscription_id, parseTradeTokens(data.trades).length);
    }
    const rows = await sql<Company>`select * from companies where id = ${company.id}`;
    return asCompany(rows[0]!);
  });

export const addCustomWork = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { name: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can add a work category.");
    const name = data.name.trim();
    if (!name) throw new Error("Name the work.");
    if (name.length > 40) throw new Error("Keep the category name under 40 characters.");
    const id = customWorkId(name);
    const existing = parseTradeTokens(company.trades);
    if (existing.some((token) => token.toLowerCase() === id.toLowerCase() || token.toLowerCase() === name.toLowerCase())) {
      return { workId: id, already: true as const };
    }
    const next = [...existing, id];
    await sql`
      update companies
      set trades = ${next.join(",")}
      where id = ${company.id}
    `;
    const { syncShopCategoryQuantity } = await import("@/lib/housefile/stripe-shop.server");
    await syncShopCategoryQuantity(company.stripe_subscription_id, next.length);
    return { workId: id, already: false as const };
  });

export const completeOnboard = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      name: string;
      trades: string[];
      book: "homedepot" | "lowes" | "starter";
      logo?: string;
      tradeLogos?: Record<string, string>;
      agreement: string;
      terms: string;
      street?: string;
      city?: string;
      state?: string;
      zip?: string;
      yearsInBusiness?: string;
      associations?: string;
      reviewGoogle?: string;
      reviewTrustpilot?: string;
      reviewNextdoor?: string;
      reviewOther?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner sets up the shop.");
    const trades = parseTradeTokens(data.trades.join(","));
    if (trades.length === 0) throw new Error("Pick at least one service.");
    const tradeLabel = trades.join(", ");
    const offered = new Set(trades);
    const keptLogos: Record<string, string> = {};
    for (const [id, src] of Object.entries(data.tradeLogos ?? {})) {
      const canonical = canonicalTradeId(id);
      if (offered.has(canonical) && !keptLogos[canonical]) keptLogos[canonical] = src;
    }
    await sql`
      update companies
      set name = ${data.name.trim() || company.name},
          trade = ${tradeLabel},
          trades = ${trades.join(",")},
          logo_src = ${data.logo?.trim() || company.logo_src},
          trade_logos = ${serializeTradeLogos(keptLogos)},
          agreement = ${data.agreement.trim() || null},
          terms = ${data.terms.trim() || null},
          street = ${data.street?.trim() || null},
          city = ${data.city?.trim() || null},
          state = ${data.state?.trim() || null},
          zip = ${data.zip?.trim() || null},
          years_in_business = ${Number.isFinite(Number.parseInt(data.yearsInBusiness ?? "", 10)) && Number.parseInt(data.yearsInBusiness ?? "", 10) > 0 ? Number.parseInt(data.yearsInBusiness ?? "", 10) : null},
          associations = ${data.associations?.trim() || null},
          review_google = ${data.reviewGoogle?.trim() || null},
          review_trustpilot = ${data.reviewTrustpilot?.trim() || null},
          review_nextdoor = ${data.reviewNextdoor?.trim() || null},
          review_other = ${data.reviewOther?.trim() || null},
          onboarded_at = ${new Date().toISOString()}
      where id = ${company.id}
    `;
    await sql`
      update price_book set active = false, updated_at = now()
      where company_id = ${company.id} and owner_id is null
    `;
    const allowed = new Set(
      trades.map((id) => WORK_BY_ID[id]?.trade).filter((trade): trade is string => Boolean(trade)),
    );
    const rows = catalogFor(data.book).filter((r) => allowed.has(r.trade));
    for (const row of rows) {
      assertBookPrices(row);
      await sql`
        insert into price_book (
          id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
          cost, sell, warranty_years, warranty_terms, description, active
        ) values (
          ${crypto.randomUUID()}, ${company.id}, ${row.trade}, ${row.slot}, ${row.manufacturer},
          ${row.product_name}, ${row.sku}, ${row.color}, ${row.unit},
          ${row.cost}, ${row.sell}, ${row.warranty_years}, ${row.warranty_terms}, ${row.description ?? null}, ${true}
        )
      `;
    }
    await seedStarterKits(sql, company.id, trades);
    const { syncShopCategoryQuantity } = await import("@/lib/housefile/stripe-shop.server");
    await syncShopCategoryQuantity(company.stripe_subscription_id, trades.length);
    return { ok: true as const };
  });

export const listTemplates = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async () => {
    const sql = await getSql();
    const templates = await sql<Template>`
      select id, company_id, name, trade, description, cover_note
      from templates
      where company_id is null
      order by name
    `;
    const items = await sql<TemplateItem>`
      select * from template_items
      where template_id in (select id from templates where company_id is null)
      order by sort_order
    `;
    const by = new Map<string, TemplateItem[]>();
    for (const item of items) {
      const list = by.get(item.template_id) ?? [];
      list.push(hydrateItem({ ...item, optional: Boolean(item.optional) }));
      by.set(item.template_id, list);
    }
    return templates.map((t) => ({ ...t, items: by.get(t.id) ?? [] }));
  });

export type WizardInput = {
  propertyId?: string;
  homeownerName: string;
  homeownerEmail: string;
  homeownerPhone?: string;
  addressLine: string;
  city: string;
  state: string;
  zip: string;
  templateId?: string;
  title?: string;
  takeoff?: Record<string, string>;
  coverPhoto?: string;
  housePhotos?: string[];
  rfpToken?: string;
  workInviteToken?: string;
  paymentLink?: string | null;
  salesEmails?: string[];
  saveOnly?: boolean;
  /** Residential (default) or commercial. Omitted = leave an existing house as it is. */
  propertyType?: "residential" | "commercial";
  /** Company / property name for a commercial property. */
  organizationName?: string;
};


/**
 * Start a Quote: saved clients/houses for the signed-in shop only, matching what
 * the contractor typed (address, client name, email, or phone). Records whose
 * stored client is the shop's own person come back with blank client fields.
 */
export const lookupQuoteClients = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: { address?: string; name?: string; email?: string; phone?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const shop = await shopPeopleFor(sql, company, { userId: context.userId, email: session?.email });
    // JobNimbus contacts only for Gutters Plus / Painting Plus, and only when the key is set.
    const matches = await lookupQuoteClientMatches({
      sql,
      companyId: company.id,
      shop,
      query: data ?? {},
      jobNimbus: {
        enabled: isJobNimbusEnabledCompany(company.id),
        apiKey: process.env.JOBNIMBUS_API_KEY,
      },
    });
    return {
      matches,
      shopEmails: shop.emails,
    };
  });

export const getQuoteHouse = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((propertyId: string) => propertyId)
  .handler(async ({ context, data: propertyId }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const property = await requireOwnedProperty(sql, company.id, propertyId);
    const facts = await sql<PropertyFact>`
      select * from property_facts where property_id = ${property.id}
    `;
    const photos = await sql<PropertyPhoto>`
      select * from property_photos
      where property_id = ${property.id}
      order by case when category = ${"exterior"} then 0 else 1 end, created_at desc
      limit 8
    `;
    return {
      property,
      facts: Object.fromEntries(facts.map((f) => [f.field_key, f.value])),
      photos,
    };
  });

async function writeFacts(
  sql: Sql,
  propertyId: string,
  facts: { fieldKey: string; value: string }[],
) {
  for (const fact of facts) {
    if (!FIELD_CATALOG.some((f) => f.key === fact.fieldKey)) continue;
    const value = fact.value.trim();
    if (!value) continue;
    await sql`
      insert into property_facts (id, property_id, field_key, value, source)
      values (${crypto.randomUUID()}, ${propertyId}, ${fact.fieldKey}, ${value}, ${"contractor"})
      on conflict (property_id, field_key)
      do update set value = excluded.value, source = excluded.source, updated_at = now()
    `;
  }
}

async function writeProposedCostsToBook(
  sql: Sql,
  companyId: string,
  lines: { bookId?: string; unit_cost?: number | null }[],
  takeoff: Record<string, string>,
) {
  for (const line of lines) {
    if (!line.bookId) continue;
    const raw = takeoff[`cost_${line.bookId}`];
    const cost = raw != null && String(raw).trim() !== "" ? num(raw) : line.unit_cost;
    if (cost == null) continue;
    await sql`
      update price_book
      set cost = ${cost},
          sell = coalesce(sell, ${cost * 1.4}),
          updated_at = now()
      where id = ${line.bookId} and company_id = ${companyId} and cost is null
    `;
  }
}

export const createProposalFromWizard = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: WizardInput) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);

    const templates = data.templateId
      ? await sql<Template>`select * from templates where id = ${data.templateId} limit 1`
      : [];
    const template = templates[0] ?? null;
    if (data.templateId && !template) throw new Error("Template not found");
    const tItems = template
      ? await sql<TemplateItem>`
          select * from template_items where template_id = ${template.id} order by sort_order
        `
      : [];
    const takeoff = data.takeoff ?? {};
    const work = workFromId(takeoff.__work) ?? (template ? workForTemplate(template.id) : undefined);
    const catalogOwner = catalogOwnerId(role, context.userId);
    if (catalogOwner) await copyOwnerCatalogToSales(sql, company.id, catalogOwner);
    const bookRows = catalogOwner
      ? await sql<PriceBookItem>`
          select * from price_book
          where company_id = ${company.id} and active = true and owner_id = ${catalogOwner}
        `
      : await sql<PriceBookItem>`
          select * from price_book
          where company_id = ${company.id} and active = true and owner_id is null
        `;
    const book = bookRows.map(hydrateBook);
    const estimate = parseEstimateLines(takeoff[ESTIMATE_KEY]);
    const editorHasLines = estimate.some((line) => line.item.trim());
    const priced = editorHasLines
      ? toQuoteLines(estimate, book)
      : work
        ? applyPriceBook(buildQuote(work.id, takeoff), book, takeoff)
        : [];
    const catalogMissing = priced.filter((l) => {
      if (!l.bookId || !l.included) return false;
      const item = book.find((b) => b.id === l.bookId);
      return Boolean(item && item.cost == null);
    });
    if (
      !data.saveOnly &&
      !estimateReady(estimate) &&
      catalogMissing.some((l) => !String(takeoff[`cost_${l.bookId}`] ?? "").trim())
    ) {
      throw new Error("Enter a cost for each product that does not have one.");
    }
    if (!data.saveOnly && !estimateReady(estimate) && priced.length === 0 && tItems.length === 0) {
      throw new Error("Add a line item from materials before sending.");
    }

    // The shop's own people are never a quote's client unless typed on purpose;
    // a house whose stored client is the shop (or a draft placeholder) takes the
    // client entered on this quote instead.
    const shopPeople = await shopPeopleFor(sql, company, { userId: context.userId, email: session?.email });
    const typedClient = { name: data.homeownerName, email: data.homeownerEmail };
    const adoptTypedClient = async (row: Property): Promise<Property> => {
      if (row.homeowner_user_id) return row;
      const next = clientForExistingHouse(
        { name: row.homeowner_name, email: row.homeowner_email },
        typedClient,
        shopPeople,
      );
      const phone = data.homeownerPhone?.trim() || null;
      if (!next.replaceStored || !next.name || !next.email) {
        if (phone && !row.homeowner_phone) {
          await sql`update properties set homeowner_phone = ${phone} where id = ${row.id}`;
          return { ...row, homeowner_phone: phone };
        }
        return row;
      }
      await sql`
        update properties
        set homeowner_name = ${next.name},
            homeowner_email = ${next.email},
            homeowner_phone = coalesce(${phone}, homeowner_phone)
        where id = ${row.id} and company_id = ${company.id}
      `;
      return (await sql<Property>`select * from properties where id = ${row.id}`)[0]!;
    };

    let property: Property;
    if (data.propertyId) {
      property = await adoptTypedClient(await requireOwnedProperty(sql, company.id, data.propertyId));
    } else {
      const address = data.addressLine.trim();
      const name = data.homeownerName.trim();
      const email = data.homeownerEmail.trim().toLowerCase();
      if (!address) throw new Error("Need a street address before this can be saved.");
      if (!data.saveOnly && (!name || !email)) throw new Error("Name, email, and address are required");
      const zip = data.zip.trim() || "—";
      const shopRows = await sql<Property>`
        select * from properties where company_id = ${company.id}
      `;
      const existingAtAddress = shopRows.find((row) =>
        sameAddress(row, { address_line: address, zip }),
      );
      if (existingAtAddress) {
        property = await adoptTypedClient(existingAtAddress);
      } else {
        const id = crypto.randomUUID();
        await sql`
          insert into properties (
            id, company_id, share_token, invite_token, invite_status,
            address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone
          ) values (
            ${id}, ${company.id}, ${slugToken()}, ${slugToken()}, ${"sent"},
            ${address}, ${data.city.trim() || "—"}, ${data.state.trim() || "—"}, ${zip},
            ${name || "Homeowner"}, ${email || "draft@planitservice.local"}, ${data.homeownerPhone?.trim() || null}
          )
        `;
        property = (await sql<Property>`select * from properties where id = ${id}`)[0]!;
      }
    }

    // Residential / Commercial tag from Start a Quote.
    if (data.propertyType === "commercial" || data.propertyType === "residential") {
      const org = data.organizationName?.trim().slice(0, 160) || null;
      await sql`
        update properties
        set property_type = ${data.propertyType},
            organization_name = case
              when ${data.propertyType} = ${"commercial"} then coalesce(${org}, organization_name)
              else organization_name
            end
        where id = ${property.id} and company_id = ${company.id}
      `;
      property = { ...property, property_type: data.propertyType };
    } else if (data.organizationName?.trim() && property.property_type === "commercial") {
      const org = data.organizationName.trim().slice(0, 160);
      await sql`update properties set organization_name = ${org} where id = ${property.id} and company_id = ${company.id}`;
    }

    const proposalId = crypto.randomUUID();
    const title = data.title?.trim() || template?.name || work?.name || "Estimate";
    const pending = !data.saveOnly && role === "sales" && catalogMissing.length > 0;
    const status = data.saveOnly ? "draft" : pending ? "pending" : "sent";
    const directory = await teamDirectoryForShop(sql, company);
    const allowed = new Set(directory.map((m) => m.email.trim().toLowerCase()));
    const sessionMail = session?.email?.trim().toLowerCase() ?? "";
    const picked = parseSalesEmails((data.salesEmails ?? []).join(",")).filter((email) => allowed.has(email));
    if (picked.length === 0 && isMail(sessionMail) && allowed.has(sessionMail)) picked.push(sessionMail);
    if (picked.length === 0 && allowed.size) picked.push([...allowed][0]!);
    const paymentLink = data.paymentLink === undefined
      ? shopPaymentLinkForWork(work?.id, company)
      : acceptPaymentLink(data.paymentLink, [company.payment_link, company.paint_payment_link]);
    await sql`
      insert into proposals (
        id, company_id, property_id, template_id, share_token, title, status, cover_note, sent_at, created_by, payment_link, sales_emails
      ) values (
        ${proposalId}, ${company.id}, ${property.id}, ${template?.id ?? null}, ${slugToken()},
        ${title}, ${status}, ${coverLetter(property.homeowner_name, work?.name ?? template?.trade ?? "work")},
        ${status === "sent" ? new Date().toISOString() : null}, ${context.userId},
        ${paymentLink}, ${joinSalesEmails(picked)}
      )
    `;
    const itemsToWrite =
      priced.length > 0
        ? priced.map((item, i) => ({
            sort_order: i + 1,
            name: item.name,
            description: item.description,
            qty: item.qty,
            unit: item.unit,
            unit_price: item.unit_price,
            unit_cost: item.unit_cost ?? null,
            included: item.included,
            optional: item.optional,
            category: item.category,
            manufacturer: item.manufacturer,
            product_name: item.product_name,
            sku: item.sku,
            color: item.color,
            warranty_years: item.warranty_years,
            warranty_terms: item.warranty_terms,
            option_id: item.optionId ?? null,
          }))
        : tItems.map((item) => ({
            sort_order: item.sort_order,
            name: item.name,
            description: item.description,
            qty: num(item.qty),
            unit: item.unit,
            unit_price: num(item.unit_price),
            unit_cost: null as number | null,
            included: true,
            optional: Boolean(item.optional),
            category: item.category,
            manufacturer: item.manufacturer,
            product_name: item.product_name,
            sku: item.sku,
            color: item.color,
            warranty_years: item.warranty_years,
            warranty_terms: item.warranty_terms,
            option_id: null,
          }));
    const createdItems: { id: string; name: string; sku: string | null; product_name: string | null }[] = [];
    for (const item of itemsToWrite) {
      const itemId = crypto.randomUUID();
      createdItems.push({
        id: itemId,
        name: item.name,
        sku: item.sku ?? null,
        product_name: item.product_name ?? null,
      });
      await sql`
        insert into proposal_items (
          id, proposal_id, sort_order, name, description, qty, unit, unit_price, unit_cost,
          included, optional, category, manufacturer, product_name, sku, color,
          warranty_years, warranty_terms, option_id
        ) values (
          ${itemId}, ${proposalId}, ${item.sort_order}, ${item.name}, ${item.description},
          ${item.qty}, ${item.unit}, ${item.unit_price}, ${item.unit_cost},
          ${item.included}, ${item.optional}, ${item.category}, ${item.manufacturer},
          ${item.product_name}, ${item.sku}, ${item.color}, ${item.warranty_years}, ${item.warranty_terms},
          ${item.option_id}
        )
      `;
    }
    if (work) {
      await writeFacts(sql, property.id, factsFromTakeoff(work, takeoff));
    }
    const housePhotos = [
      ...(Array.isArray(data.housePhotos) ? data.housePhotos : []),
      data.coverPhoto ?? "",
    ]
      .map((src) => src.trim())
      .filter((src) => src.startsWith("data:image/") || src.startsWith("/"));
    const uniqueHouse = [...new Set(housePhotos)].slice(0, 8);
    const existingSrc = new Set(
      (
        await sql<{ src: string }>`
          select src from property_photos where property_id = ${property.id}
        `
      ).map((row) => row.src),
    );
    let houseOrder = 0;
    for (const src of uniqueHouse) {
      if (existingSrc.has(src)) continue;
      await sql`
        insert into property_photos (id, property_id, src, caption, category, uploaded_by)
        values (
          ${crypto.randomUUID()}, ${property.id}, ${src},
          ${houseOrder === 0 ? "House photo" : "House photo"},
          ${houseOrder === 0 ? "exterior" : "general"}, ${"contractor"}
        )
      `;
      existingSrc.add(src);
      houseOrder += 1;
    }

    const linkedItemIds = new Set<string>();
    for (const photo of estimatePhotos(estimate)) {
      const capLower = photo.caption.trim().toLowerCase();
      const matched = createdItems.find((ci) => ci.name.trim().toLowerCase() === capLower);
      const category = matched ? linePhotoCategory(matched.id) : "job";
      if (matched) linkedItemIds.add(matched.id);
      await sql`
        insert into property_photos (id, property_id, src, caption, category, uploaded_by)
        values (
          ${crypto.randomUUID()}, ${property.id}, ${photo.src},
          ${photo.caption}, ${category}, ${"contractor"}
        )
      `;
    }
    for (const ci of createdItems) {
      if (linkedItemIds.has(ci.id)) continue;
      const matchBook = book.find(
        (b) =>
          b.photo &&
          ((ci.sku && b.sku && b.sku === ci.sku) ||
            (ci.product_name && b.product_name.trim().toLowerCase() === ci.product_name.trim().toLowerCase()) ||
            b.product_name.trim().toLowerCase() === ci.name.trim().toLowerCase()),
      );
      if (matchBook?.photo) {
        linkedItemIds.add(ci.id);
        await sql`
          insert into property_photos (id, property_id, src, caption, category, uploaded_by)
          values (
            ${crypto.randomUUID()}, ${property.id}, ${matchBook.photo},
            ${ci.name}, ${linePhotoCategory(ci.id)}, ${"contractor"}
          )
        `;
      }
    }

    if (role === "owner") {
      await writeProposedCostsToBook(sql, company.id, priced, takeoff);
    }
    await sql`
      insert into proposal_messages (id, proposal_id, author_role, author_name, body)
      values (
        ${crypto.randomUUID()}, ${proposalId}, ${"contractor"}, ${company.name},
        ${`First draft for ${property.address_line}. Please review, add photos, and note anything we missed.`}
      )
    `;
    if (status === "sent") {
      await sql`update properties set invite_status = ${"sent"} where id = ${property.id}`;
    }
    await attachHomeownerIfKnown(sql, property.id, property.homeowner_email);
    if (data.rfpToken) {
      await attachRfpQuote(sql, data.rfpToken, company.id, proposalId, property);
    }
    if (data.workInviteToken) {
      await attachNamedWorkInvite(sql, data.workInviteToken, company, property, proposalId);
    }
    const proposal = (await sql<Proposal>`select * from proposals where id = ${proposalId}`)[0]!;
    let emailed = false;
    if (data.saveOnly) {
      return {
        propertyId: property.id,
        proposalId: proposal.id,
        houseToken: property.share_token,
        inviteToken: property.invite_token,
        proposalToken: proposal.share_token,
        homeownerEmail: property.homeowner_email,
        homeownerName: property.homeowner_name,
        address: `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`,
        companyName: company.name,
        pending: false,
        emailed: false,
        saved: true as const,
      };
    }
    if (pending) {
      await notifyEstimateReview(
        sql,
        proposal,
        `${proposal.title} needs the shop Owner to review costs before it can go to the homeowner.`,
        "owner",
      );
    } else {
      try {
        const { deliverEstimateEmail } = await import("./mail");
        const items = await sql<ProposalItem>`select * from proposal_items where proposal_id = ${proposal.id} order by sort_order`;
        const letter = await deliverEstimateEmail({
          property,
          proposal,
          company,
          items,
          salesReps: await salesRepsForProposal(sql, proposal),
        });
        await recordProposalSend(sql, proposal, items, letter);
        emailed = true;
      } catch (err) {
        console.error("[mail] estimate send failed", err);
      }
      await notifyEstimateReview(
        sql,
        proposal,
        `${company.name} sent ${proposal.title} for review.`,
        "file",
        [property.homeowner_email],
      );
    }
    return {
      propertyId: property.id,
      proposalId: proposal.id,
      houseToken: property.share_token,
      inviteToken: property.invite_token,
      proposalToken: proposal.share_token,
      homeownerEmail: property.homeowner_email,
      homeownerName: property.homeowner_name,
      address: `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`,
      companyName: company.name,
      pending,
      emailed,
      saved: false as const,
    };
  });

export const getContractorProperty = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const property = await requireOwnedProperty(sql, company.id, id);
    return loadHouse(sql, property);
  });

export const getContractorProposal = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${id} and company_id = ${company.id} limit 1
    `;
    if (!rows[0]) throw new Error("Proposal not found");
    const property = (await sql<Property>`select * from properties where id = ${rows[0].property_id} limit 1`)[0];
    if (property) {
      await syncProposalDeliveryFromResend(sql, rows[0], property, company.name);
    }
    return loadProposal(sql, rows[0]);
  });

export const updateProposalMeta = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      id: string;
      title: string;
      coverNote: string;
      coverPhoto?: string | null;
      logoSrc?: string | null;
      paymentLink?: string | null;
      salesEmails?: string[];
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    let paymentLink: string | null | undefined;
    if (data.paymentLink !== undefined) {
      // Stored values for this estimate and its own shop are not edits (grandfathered).
      const current = (
        await sql<{ payment_link: string | null }>`
          select payment_link from proposals where id = ${data.id} and company_id = ${company.id}
        `
      )[0];
      paymentLink = acceptPaymentLink(data.paymentLink, [current?.payment_link, company.payment_link, company.paint_payment_link]);
    }
    const salesEmails =
      data.salesEmails === undefined ? undefined : joinSalesEmails(data.salesEmails);
    if (data.coverPhoto !== undefined) {
      await sql`
        update proposals
        set title = ${data.title.trim()}, cover_note = ${data.coverNote}, cover_photo_src = ${data.coverPhoto}
        where id = ${data.id} and company_id = ${company.id}
      `;
    } else {
      await sql`
        update proposals
        set title = ${data.title.trim()}, cover_note = ${data.coverNote}
        where id = ${data.id} and company_id = ${company.id}
      `;
    }
    if (data.logoSrc !== undefined) {
      await sql`
        update proposals set logo_src = ${data.logoSrc} where id = ${data.id} and company_id = ${company.id}
      `;
    }
    if (paymentLink !== undefined) {
      await sql`
        update proposals set payment_link = ${paymentLink} where id = ${data.id} and company_id = ${company.id}
      `;
    }
    if (salesEmails !== undefined) {
      await sql`
        update proposals set sales_emails = ${salesEmails} where id = ${data.id} and company_id = ${company.id}
      `;
    }
    return { ok: true as const };
  });

export const setPropertyStreetViewStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; status: StreetViewStatus }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const prop = (
      await sql<{ id: string }>`
        select id from properties where id = ${data.propertyId} and company_id = ${company.id}
      `
    )[0];
    if (!prop) throw new Error("Property not found");
    const status: StreetViewStatus =
      data.status === "confirmed" || data.status === "rejected" ? data.status : "pending";
    await writeFacts(sql, prop.id, [{ fieldKey: STREET_VIEW_CONFIRM_FACT_KEY, value: status }]);
    return { ok: true as const, status };
  });

export const upsertProposalItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      proposalId: string;
      itemId?: string;
      name: string;
      description: string;
      qty: number;
      unit: string;
      unitPrice: number;
      optional: boolean;
      manufacturer: string;
      productName: string;
      color: string;
      warrantyYears: number | null;
      warrantyTerms: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const owned = await sql<{ id: string }>`
      select id from proposals where id = ${data.proposalId} and company_id = ${company.id}
    `;
    if (!owned[0]) throw new Error("Proposal not found");
    if (data.itemId) {
      const current = await sql<ProposalItem>`
        select * from proposal_items where id = ${data.itemId} and proposal_id = ${data.proposalId}
      `;
      const nextReview =
        current[0]?.review_status === "change_review" ? "change_accepted" : current[0]?.review_status ?? null;
      await sql`
        update proposal_items set
          name = ${data.name.trim()},
          description = ${data.description.trim() || null},
          qty = ${num(data.qty)},
          unit = ${data.unit.trim() || "ls"},
          unit_price = ${num(data.unitPrice)},
          optional = ${data.optional},
          manufacturer = ${data.manufacturer.trim() || null},
          product_name = ${data.productName.trim() || null},
          color = ${data.color.trim() || null},
          warranty_years = ${data.warrantyYears},
          warranty_terms = ${data.warrantyTerms.trim() || null},
          review_status = ${nextReview}
        where id = ${data.itemId} and proposal_id = ${data.proposalId}
      `;
      if (current[0]?.review_status === "change_review") {
        const proposal = (
          await sql<Proposal>`select * from proposals where id = ${data.proposalId} limit 1`
        )[0];
        if (proposal) {
          await notifyEstimateReview(
            sql,
            proposal,
            `${company.name} reviewed your note on ${data.name.trim()}. The estimate is updated.`,
            "file",
            session?.email ? [session.email] : [],
          );
        }
      }
      return { id: data.itemId };
    }

    const max = await sql<{ m: number }>`
      select coalesce(max(sort_order), 0)::int as m from proposal_items where proposal_id = ${data.proposalId}
    `;
    const id = crypto.randomUUID();
    await sql`
      insert into proposal_items (
        id, proposal_id, sort_order, name, description, qty, unit, unit_price,
        included, optional, manufacturer, product_name, color, warranty_years, warranty_terms
      ) values (
        ${id}, ${data.proposalId}, ${num(max[0]?.m) + 1}, ${data.name.trim()},
        ${data.description.trim() || null}, ${num(data.qty)}, ${data.unit.trim() || "ls"},
        ${num(data.unitPrice)}, ${true}, ${data.optional},
        ${data.manufacturer.trim() || null}, ${data.productName.trim() || null},
        ${data.color.trim() || null}, ${data.warrantyYears}, ${data.warrantyTerms.trim() || null}
      )
    `;
    return { id };
  });

export const addContractorMessage = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string; body: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const owned = await sql<{ id: string }>`
      select id from proposals where id = ${data.proposalId} and company_id = ${company.id}
    `;
    if (!owned[0]) throw new Error("Proposal not found");
    const body = data.body.trim();
    if (!body) throw new Error("Write a note first");
    await sql`
      insert into proposal_messages (id, proposal_id, author_role, author_name, body)
      values (${crypto.randomUUID()}, ${data.proposalId}, ${"contractor"}, ${company.name}, ${body})
    `;
    const proposal = (
      await sql<Proposal>`select * from proposals where id = ${data.proposalId} limit 1`
    )[0];
    if (proposal) {
      await notifyEstimateReview(
        sql,
        proposal,
        `${company.name} left a note on ${proposal.title}: ${body}`,
        "file",
        session?.email ? [session.email] : [],
      );
    }
    return { ok: true as const };
  });

export const completeProposal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${data.proposalId} and company_id = ${company.id} limit 1
    `;
    const proposal = rows[0];
    if (!proposal) throw new Error("Proposal not found");
    if (proposal.status !== "accepted" && proposal.status !== "completed") {
      throw new Error("Mark the job complete after the estimate is accepted.");
    }
    const actor = session?.email || company.name;
    await withTransaction(async (tx) => {
      // Idempotent: filing already happened on accept; this never adds a second row.
      await writeAcceptedWorkToFiles(tx, proposal);
      // One action: proposal -> completed and, if the shop opened one, WO -> complete.
      await completeWorkOrderForProposal(tx, company.id, proposal.id, actor);
      // Service rider series: completing one visit does not end the contract while later visits remain.
      if (await seriesFinished(tx, company.id, proposal.id)) {
        await tx`update proposals set status = ${"completed"} where id = ${proposal.id} and company_id = ${company.id}`;
      }
    });
    const written = await sql<{ id: string }>`
      select id from jobs
      where proposal_id = ${proposal.id} and property_id = ${proposal.property_id}
      limit 1
    `;
    return { jobId: written[0]?.id ?? proposal.id };
  });

export const upsertFactContractor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; fieldKey: string; value: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    await requireOwnedProperty(sql, company.id, data.propertyId);
    const value = data.value.trim();
    if (!value) {
      await sql`delete from property_facts where property_id = ${data.propertyId} and field_key = ${data.fieldKey}`;
      return { ok: true as const };
    }
    await sql`
      insert into property_facts (id, property_id, field_key, value, source)
      values (${crypto.randomUUID()}, ${data.propertyId}, ${data.fieldKey}, ${value}, ${"contractor"})
      on conflict (property_id, field_key)
      do update set value = excluded.value, source = excluded.source, updated_at = now()
    `;
    return { ok: true as const };
  });

export const addPhotoContractor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { propertyId: string; src: string; caption: string; category: string }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    await requireOwnedProperty(sql, company.id, data.propertyId);
    if (!data.src.startsWith("data:image/") && !data.src.startsWith("/")) {
      throw new Error("Invalid photo");
    }
    const count = await sql<{ c: number }>`
      select count(*)::int as c from property_photos where property_id = ${data.propertyId}
    `;
    if (num(count[0]?.c) >= 12) throw new Error("This Property Record already has 12 photos");
    await sql`
      insert into property_photos (id, property_id, src, caption, category, uploaded_by)
      values (
        ${crypto.randomUUID()}, ${data.propertyId}, ${data.src},
        ${data.caption.trim() || null}, ${data.category || "general"}, ${"contractor"}
      )
    `;
    return { ok: true as const };
  });

export const suggestAddresses = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data }): Promise<AddressHit[]> => {
    const q = data.trim().slice(0, 80);
    if (q.length < 4) return [];
    try {
      return await suggestFromPhoton(q);
    } catch {
      return [];
    }
  });

export const standardizeAddress = createServerFn({ method: "GET" })
  .validator((query: string) => query)
  .handler(async ({ data }): Promise<AddressHit> => {
    return geocodeLine(data);
  });

export const checkAddressClaimed = createServerFn({ method: "POST" })
  .middleware([optionalAuthMiddleware])
  .validator((input: { addressLine: string; zip?: string }) => input)
  .handler(async ({ data, context }) => {
    const address = data.addressLine.trim();
    if (address.length < 3) return { claimed: false as const };
    const sql = await getSql();
    const hit = await findClaimedByOther(sql, {
      addressLine: address,
      zip: data.zip,
      userId: context.userId,
    });
    return { claimed: Boolean(hit) };
  });

export const peekHouseByAddress = createServerFn({ method: "GET" })
  .middleware([optionalAuthMiddleware])
  .validator((query: string) => query)
  .handler(async ({ data: query, context }): Promise<AddressTease> => {
    const q = query.trim().slice(0, 80);
    if (q.length < 3) {
      return emptyTease(q);
    }
    const std = await standardizeFromCensus(q);
    const sql = await getSql();
    const like = `%${q.toLowerCase()}%`;
    const likeStd = `%${std.address.toLowerCase()}%`;
    const rows = await sql<Property>`
      select * from properties
      where lower(address_line) like ${like}
         or lower(address_line) like ${likeStd}
         or lower(city) like ${like}
         or lower(address_line || ' ' || city || ' ' || state || ' ' || zip) like ${like}
         or lower(address_line || ' ' || city || ' ' || state || ' ' || zip) like ${"%" + std.line.toLowerCase() + "%"}
      order by created_at
      limit 1
    `;
    const property = rows[0];
    if (!property) {
      const tease = emptyTease(std.line, std);
      await writeLead(sql, {
        query: q,
        address: tease.address,
        city: tease.city,
        state: tease.state,
        zip: tease.zip,
        workId: null,
        found: false,
      });
      return tease;
    }

    const factRows = await sql<PropertyFact>`
      select * from property_facts where property_id = ${property.id}
    `;
    const byKey = Object.fromEntries(factRows.map((f) => [f.field_key, f.value]));
    const teaseKeys = ["year_built", "square_feet", "stories"];
    const facts = teaseKeys
      .map((key) => {
        const def = FIELD_CATALOG.find((f) => f.key === key);
        const value = byKey[key];
        if (!def || !value) return null;
        return { key, label: def.label, value };
      })
      .filter((f): f is { key: string; label: string; value: string } => Boolean(f));

    const jobRows = await sql<Job>`
      select * from jobs where property_id = ${property.id} order by completed_at desc limit 3
    `;
    const photos = await sql<PropertyPhoto>`
      select * from property_photos
      where property_id = ${property.id}
      order by case when category = ${"exterior"} then 0 else 1 end, created_at
      limit 1
    `;

    let owned = false;
    if (context.userId) {
      const email = context.email?.trim().toLowerCase() ?? "";
      const asOwner = await sql<{ id: string }>`
        select id from companies where id = ${property.company_id} and user_id = ${context.userId} limit 1
      `;
      const asSeat = email
        ? await sql<{ id: string }>`
            select id from company_members
            where company_id = ${property.company_id}
              and (user_id = ${context.userId} or lower(email) = ${email})
            limit 1
          `
        : await sql<{ id: string }>`
            select id from company_members
            where company_id = ${property.company_id} and user_id = ${context.userId}
            limit 1
          `;
      owned = Boolean(asOwner[0] || asSeat[0]);
    }

    if (!owned) {
      await writeLead(sql, {
        query: q,
        address: property.address_line,
        city: property.city,
        state: property.state,
        zip: property.zip,
        workId: null,
        found: true,
      });
    }

    return {
      found: true,
      owned,
      propertyId: owned ? property.id : null,
      address: property.address_line,
      city: property.city,
      state: property.state,
      zip: property.zip,
      lat: std.lat ?? null,
      lng: std.lng ?? null,
      photo: photos[0]?.src ?? null,
      facts,
      jobs: jobRows.map((j) => ({
        title: j.title,
        year: String(new Date(j.completed_at).getFullYear()),
      })),
      factCount: factRows.filter((f) => String(f.value ?? "").trim()).length,
      totalCount: FIELD_CATALOG.length,
    };
  });

function emptyTease(query: string, hit?: AddressHit): AddressTease {
  const parsed = hit ?? parseStreet(query);
  return {
    found: false,
    owned: false,
    propertyId: null,
    address: parsed.address || query,
    city: parsed.city,
    state: parsed.state,
    zip: parsed.zip,
    lat: parsed.lat ?? null,
    lng: parsed.lng ?? null,
    photo: null,
    facts: [],
    jobs: [],
    factCount: 0,
    totalCount: FIELD_CATALOG.length,
  };
}

async function writeLead(
  sql: Sql,
  lead: {
    query: string;
    address: string;
    city: string;
    state: string;
    zip: string;
    workId: string | null;
    found: boolean;
  },
) {
  const address = lead.address.trim().slice(0, 120);
  if (address.length < 3) return;
  await sql`
    insert into quote_leads (id, query, address, city, state, zip, work_id, found)
    values (
      ${crypto.randomUUID()},
      ${lead.query.trim().slice(0, 80)},
      ${address},
      ${lead.city.trim().slice(0, 80)},
      ${lead.state.trim().slice(0, 8)},
      ${lead.zip.trim().slice(0, 12)},
      ${lead.workId},
      ${lead.found}
    )
  `;
}

export type QuoteLead = {
  id: string;
  query: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  work_id: string | null;
  found: boolean;
  created_at: string;
};

export const captureQuoteLead = createServerFn({ method: "POST" })
  .validator((input: {
    address: string;
    city?: string;
    state?: string;
    zip?: string;
    workId: string;
    found?: boolean;
  }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    await writeLead(sql, {
      query: data.address,
      address: data.address,
      city: data.city ?? "",
      state: data.state ?? "",
      zip: data.zip ?? "",
      workId: data.workId,
      found: Boolean(data.found),
    });
    return { ok: true as const };
  });

export const listQuoteLeads = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can read inbound leads.");
    const rows = await sql<QuoteLead>`
      select * from quote_leads order by created_at desc limit 100
    `;
    return { leads: rows };
  });

export type PublicShop = {
  slug: string;
  name: string;
  trade: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  logo_src: string | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  years_in_business: number | null;
  associations: string | null;
  review_google: string | null;
  review_trustpilot: string | null;
  review_nextdoor: string | null;
  review_other: string | null;
  trades: string[];
};

export const getPublicShop = createServerFn({ method: "GET" })
  .validator((slug: string) => slug)
  .handler(async ({ data: slug }): Promise<PublicShop> => {
    const sql = await getSql();
    const needle = slug.trim().toLowerCase();
    if (!needle) throw new Error("Shop not found");
    const rows = await sql<Company>`
      select * from companies
      where slug = ${needle} and shop_paid_at is not null and id <> ${HOUSEHOLD_COMPANY}
      limit 1
    `;
    const aliased = rows[0]
      ? []
      : await sql<Company>`
          select c.* from shop_slug_aliases a
          join companies c on c.id = a.company_id
          where a.slug = ${needle} and c.shop_paid_at is not null and c.id <> ${HOUSEHOLD_COMPANY}
          limit 1
        `;
    const company = rows[0] ?? aliased[0];
    if (!company) {
      if (dbSource === "pglite" && (needle === "painting-plus" || needle === "gutters-plus")) {
        return {
          slug: needle,
          name: "Painting Plus",
          trade: "paint",
          phone: "6786980393",
          email: "albin@guttersplus.com",
          website: null,
          logo_src: "/painting-plus-logo.svg",
          street: "129 Powers Ferry Rd, SE",
          city: "Marietta",
          state: "GA",
          zip: "30067",
          years_in_business: 30,
          associations: "BBB · Licensed GC",
          review_google: null,
          review_trustpilot: null,
          review_nextdoor: null,
          review_other: null,
          trades: ["gutters", "windows", "roof", "siding", "paint", "deck", "drainage"],
        };
      }
      throw new Error("Shop not found");
    }
    const hydrated = asCompany(company);
    const publicName = needle === "painting-plus" ? "Painting Plus" : hydrated.name;
    return {
      slug: needle,
      name: publicName,
      trade: hydrated.trade,
      phone: hydrated.phone,
      email: hydrated.email,
      website: hydrated.website,
      logo_src: hydrated.logo_src,
      street: hydrated.street,
      city: hydrated.city,
      state: hydrated.state,
      zip: hydrated.zip,
      years_in_business: hydrated.years_in_business,
      associations: hydrated.associations,
      review_google: hydrated.review_google,
      review_trustpilot: hydrated.review_trustpilot,
      review_nextdoor: hydrated.review_nextdoor,
      review_other: hydrated.review_other,
      trades: workTypesFor(hydrated.trades).map((w) => w.id),
    };
  });

export const getHouseByToken = createServerFn({ method: "GET" })
  .validator((token: string) => token)
  .handler(async ({ data: token }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${token} or invite_token = ${token} limit 1
    `;
    if (!rows[0]) throw new Error("Property Record not found");
    if (token === rows[0].invite_token && rows[0].invite_status !== "claimed") {
      await sql`update properties set invite_status = ${"claimed"} where id = ${rows[0].id}`;
      rows[0].invite_status = "claimed";
    }
    const house = await loadHouse(sql, rows[0]);
    return {
      ...house,
      proposals: house.proposals.filter((pr) => pr.status !== "pending" && pr.status !== "draft"),
    };
  });

export const getProposalByToken = createServerFn({ method: "GET" })
  .validator((token: string) => token)
  .handler(async ({ data: token }) => {
    const sql = await getSql();
    const rows = await sql<Proposal>`select * from proposals where share_token = ${token} limit 1`;
    if (!rows[0]) throw new Error("Proposal not found");
    if (rows[0].status === "pending") throw new Error("This quote is waiting on the shop.");
    await recordEstimateView(sql, rows[0]);
    return loadProposal(sql, rows[0]);
  });

export const upsertFactPublic = createServerFn({ method: "POST" })
  .validator((input: { token: string; fieldKey: string; value: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${data.token} or invite_token = ${data.token} limit 1
    `;
    if (!rows[0]) throw new Error("Property Record not found");
    const value = data.value.trim();
    if (!FIELD_CATALOG.some((f) => f.key === data.fieldKey)) throw new Error("Unknown field");
    if (!value) {
      await sql`delete from property_facts where property_id = ${rows[0].id} and field_key = ${data.fieldKey}`;
      return { ok: true as const };
    }
    await sql`
      insert into property_facts (id, property_id, field_key, value, source)
      values (${crypto.randomUUID()}, ${rows[0].id}, ${data.fieldKey}, ${value}, ${"homeowner"})
      on conflict (property_id, field_key)
      do update set value = excluded.value, source = excluded.source, updated_at = now()
    `;
    return { ok: true as const };
  });

export const addPhotoPublic = createServerFn({ method: "POST" })
  .validator(
    (input: { token: string; src: string; caption: string; category: string }) => input,
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${data.token} or invite_token = ${data.token} limit 1
    `;
    if (!rows[0]) throw new Error("Property Record not found");
    if (!data.src.startsWith("data:image/")) throw new Error("Invalid photo");
    const count = await sql<{ c: number }>`
      select count(*)::int as c from property_photos where property_id = ${rows[0].id}
    `;
    if (num(count[0]?.c) >= 12) throw new Error("This Property Record already has 12 photos");
    await sql`
      insert into property_photos (id, property_id, src, caption, category, uploaded_by)
      values (
        ${crypto.randomUUID()}, ${rows[0].id}, ${data.src},
        ${data.caption.trim() || null}, ${data.category || "general"}, ${"homeowner"}
      )
    `;
    return { ok: true as const };
  });


export const deletePhotoPublic = createServerFn({ method: "POST" })
  .validator((input: { token: string; photoId: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${data.token} or invite_token = ${data.token} limit 1
    `;
    if (!rows[0]) throw new Error("Property Record not found");
    await sql`
      delete from property_photos where id = ${data.photoId} and property_id = ${rows[0].id}
    `;
    return { ok: true as const };
  });

export const deletePhotoContractor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; photoId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    await requireOwnedProperty(sql, company.id, data.propertyId);
    await sql`
      delete from property_photos where id = ${data.photoId} and property_id = ${data.propertyId}
    `;
    return { ok: true as const };
  });

export const reviseProposalPublic = createServerFn({ method: "POST" })
  .validator(
    (input: {
      token: string;
      itemId: string;
      included?: boolean;
      homeownerNote?: string;
      reviewStatus?: string;
    }) => input,
  )
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Proposal>`select * from proposals where share_token = ${data.token} limit 1`;
    if (!rows[0]) throw new Error("Proposal not found");
    const items = await sql<ProposalItem>`
      select * from proposal_items where id = ${data.itemId} and proposal_id = ${rows[0].id}
    `;
    if (!items[0]) throw new Error("Line not found");
    const included =
      items[0].optional && typeof data.included === "boolean" ? data.included : items[0].included;
    const note =
      data.homeownerNote !== undefined ? data.homeownerNote.trim() || null : items[0].homeowner_note;
    const review =
      data.reviewStatus !== undefined ? data.reviewStatus : items[0].review_status ?? null;
    await sql`
      update proposal_items
      set included = ${Boolean(included)}, homeowner_note = ${note}, review_status = ${review}
      where id = ${data.itemId}
    `;
    if (rows[0].status === "sent") {
      await sql`update proposals set status = ${"revised"} where id = ${rows[0].id}`;
    }
    if (data.homeownerNote !== undefined && note && note !== items[0].homeowner_note) {
      await recordProposalEvent(sql, rows[0].id, "noted", items[0].name);
      await notifyEstimateReview(
        sql,
        rows[0],
        `A note on ${items[0].name} needs review: ${note}`,
        "shop",
      );
    }
    return { ok: true as const };
  });

export const pingEstimateReview = createServerFn({ method: "POST" })
  .validator((input: { token: string; audience: "file" | "shop" }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Proposal>`select * from proposals where share_token = ${data.token} limit 1`;
    if (!rows[0]) throw new Error("Proposal not found");
    if (rows[0].status === "pending") throw new Error("This quote is waiting on the shop.");
    if (rows[0].status === "accepted" || rows[0].status === "completed") {
      throw new Error("This estimate is already accepted.");
    }
    const reason =
      data.audience === "shop"
        ? `${rows[0].title} needs the shop to review it.`
        : `${rows[0].title} is ready for review.`;
    const result = await notifyEstimateReview(sql, rows[0], reason, data.audience);
    if (result.emailed === 0) {
      throw new Error("No one to email for this estimate.");
    }
    return { ok: true as const, emailed: result.emailed };
  });

export const addHomeownerMessage = createServerFn({ method: "POST" })
  .validator((input: { token: string; body: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Proposal>`select * from proposals where share_token = ${data.token} limit 1`;
    if (!rows[0]) throw new Error("Proposal not found");
    const property = (await sql<Property>`select * from properties where id = ${rows[0].property_id}`)[0]!;
    const body = data.body.trim();
    if (!body) throw new Error("Write a note first");
    await sql`
      insert into proposal_messages (id, proposal_id, author_role, author_name, body)
      values (${crypto.randomUUID()}, ${rows[0].id}, ${"homeowner"}, ${property.homeowner_name}, ${body})
    `;
    if (rows[0].status === "sent") {
      await sql`update proposals set status = ${"revised"} where id = ${rows[0].id}`;
    }
    await recordProposalEvent(sql, rows[0].id, "noted", "Homeowner note");
    await notifyEstimateReview(
      sql,
      rows[0],
      `${property.homeowner_name} left a note on ${rows[0].title}: ${body}`,
      "shop",
    );
    return { ok: true as const };
  });

export const acceptProposalPublic = createServerFn({ method: "POST" })
  .validator((input: { token: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Proposal>`select * from proposals where share_token = ${data.token} limit 1`;
    if (!rows[0]) throw new Error("Proposal not found");
    const openNotes = await sql<{ id: string }>`
      select id from proposal_items
      where proposal_id = ${rows[0].id} and review_status = ${"change_review"}
      limit 1
    `;
    if (openNotes[0]) {
      throw new Error("Resolve the open notes before this estimate can be accepted.");
    }
    const already = rows[0].status === "accepted" || rows[0].status === "completed";
    if (!already) {
      const hold = easternToday();
      const started = new Date();
      await sql`
        update proposals
        set status = ${"accepted"},
            accepted_at = now(),
            started_work_at = coalesce(started_work_at, now()),
            scheduled_on = coalesce(scheduled_on, ${hold}::date)
        where id = ${rows[0].id}
      `;
      const { stampComplimentaryWindow } = await import("./booking");
      await stampComplimentaryWindow(sql, rows[0].property_id, started);
      await sql`
        update proposal_items
        set review_status = ${"accepted"}
        where proposal_id = ${rows[0].id} and included = true
      `;
    }
    const proposal = (await sql<Proposal>`select * from proposals where id = ${rows[0].id}`)[0]!;
    await writeAcceptedWorkToFiles(sql, proposal);
    // Accepted estimates get a work order right away so the shop can assign a
    // worker. Idempotent (one WO per proposal). Never block the customer's
    // accept if this fails; the shop can still open one from the proposal.
    try {
      await ensureWorkOrder(sql, proposal.id, "Accepted by customer");
    } catch (err) {
      console.error("[work-orders] auto-create on accept failed", err);
    }
    const property = (await sql<Property>`select * from properties where id = ${proposal.property_id}`)[0]!;
    const company = asCompany(
      (await sql<Company>`select * from companies where id = ${proposal.company_id}`)[0]!,
    );
    const items = await sql<ProposalItem>`
      select * from proposal_items where proposal_id = ${proposal.id} order by sort_order
    `;
    let emailed = false;
    if (!already) {
      await recordProposalEvent(sql, proposal.id, "accepted", "Accepted the estimate");
      try {
        const { deliverAcceptedEstimateEmail } = await import("./mail");
        await deliverAcceptedEstimateEmail({
          property,
          proposal,
          company,
          items: items.map((i) =>
            hydrateItem({ ...i, included: Boolean(i.included), optional: Boolean(i.optional) }),
          ),
          salesRep: await salesRepForProposal(sql, proposal),
          salesReps: await salesRepsForProposal(sql, proposal),
        });
        emailed = true;
      } catch (err) {
        console.error("[mail] accepted estimate send failed", err);
      }
    }
    return { ok: true as const, emailed };
  });

/**
 * "Accept by phone": the shop records the client's verbal confirmation.
 * Same acceptance side effects as acceptProposalPublic (accepted status,
 * accepted_at, schedule hold, complimentary window, Property Record filing,
 * work order auto-create, accepted-estimate email to the homeowner), plus an
 * audit trail naming who recorded the verbal confirmation.
 */
export const acceptProposalVerbal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string; note?: string | null }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const actor = session?.email || company.name;
    const result = await acceptProposalVerbalForShop(
      sql,
      { proposalId: data.proposalId, companyId: company.id, actor, note: data.note ?? null },
      {
        fileAcceptedWork: (db, proposal) => writeAcceptedWorkToFiles(db, proposal as Proposal),
        stampComplimentaryWindow: async (db, propertyId, startedAt) => {
          const { stampComplimentaryWindow } = await import("./booking");
          await stampComplimentaryWindow(db, propertyId, startedAt);
        },
        sundayOfWeek,
      },
    );
    let emailed = false;
    if (result.sendAcceptedEmail) {
      try {
        const proposal = (await sql<Proposal>`select * from proposals where id = ${data.proposalId}`)[0]!;
        const property = (await sql<Property>`select * from properties where id = ${proposal.property_id}`)[0]!;
        const items = await sql<ProposalItem>`
          select * from proposal_items where proposal_id = ${proposal.id} order by sort_order
        `;
        const { deliverAcceptedEstimateEmail } = await import("./mail");
        await deliverAcceptedEstimateEmail({
          property,
          proposal,
          company,
          items: items.map((i) =>
            hydrateItem({ ...i, included: Boolean(i.included), optional: Boolean(i.optional) }),
          ),
          salesRep: await salesRepForProposal(sql, proposal),
          salesReps: await salesRepsForProposal(sql, proposal),
        });
        emailed = true;
      } catch (err) {
        console.error("[mail] accepted estimate send failed (verbal)", err);
      }
    }
    return { ok: true as const, already: result.already, emailed, workOrderId: result.workOrderId };
  });

export const scheduleSoldEstimate = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { proposalId: string; scheduledOn: string; scheduledNote?: string; notify?: boolean }) =>
      input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${data.proposalId} and company_id = ${company.id} limit 1
    `;
    const proposal = rows[0];
    if (!proposal) throw new Error("Proposal not found");
    if (proposal.status !== "accepted" && proposal.status !== "completed") {
      throw new Error("Schedule the job after the estimate is sold.");
    }
    const scheduledOn = parseIsoDate(data.scheduledOn);
    if (!scheduledOn) throw new Error("Need a real date.");
    const note = data.scheduledNote?.trim() || "";
    if (note.length < 2) throw new Error("Write a note before updating the service date.");
    const property = (
      await sql<Property>`select * from properties where id = ${proposal.property_id} limit 1`
    )[0];
    const to = property?.homeowner_email?.trim() ?? "";
    if (!to.includes("@")) throw new Error("This customer has no email on the record.");
    const { shortDate } = await import("./format");
    const { deliverServiceDateEmail } = await import("./mail");
    await deliverServiceDateEmail({
      to,
      name: property?.homeowner_name || "there",
      company: company.name,
      address: property
        ? `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`
        : "",
      title: proposal.title,
      serviceDate: shortDate(scheduledOn),
      serviceDay: scheduledOn,
      note,
      replyTo: company.email,
      eventUid: `service-date-${proposal.id}@mail.planitservice.com`,
    });
    await sql`
      update proposals
      set scheduled_on = ${scheduledOn}::date, scheduled_note = ${note}
      where id = ${proposal.id}
    `;
    await syncWorkOrderStartFromProposal(
      sql,
      company.id,
      proposal.id,
      scheduledOn,
      session?.email || company.name,
    );
    return { ok: true as const, scheduledOn, emailed: true };
  });

export const draftCoverNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { templateName: string; address: string; homeownerName: string }) => input)
  .handler(async ({ data }) => {
    const trade = data.templateName.replace(/—/g, " ").split(" ")[0] || "work";
    return { ok: true as const, text: coverLetter(data.homeownerName, trade.toLowerCase()) };
  });

async function cloneProperty(sql: Sql, source: Property, companyId: string): Promise<Property> {
  const id = crypto.randomUUID();
  await sql`
    insert into properties (
      id, company_id, share_token, invite_token, invite_status,
      address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_phone, notes
    ) values (
      ${id}, ${companyId}, ${slugToken()}, ${slugToken()}, ${"claimed"},
      ${source.address_line}, ${source.city}, ${source.state}, ${source.zip},
      ${source.homeowner_name}, ${source.homeowner_email}, ${source.homeowner_phone}, ${source.notes}
    )
  `;

  const facts = await sql<PropertyFact>`select * from property_facts where property_id = ${source.id}`;
  for (const f of facts) {
    await sql`
      insert into property_facts (id, property_id, field_key, value, source)
      values (${crypto.randomUUID()}, ${id}, ${f.field_key}, ${f.value}, ${f.source})
    `;
  }

  const photos = await sql<PropertyPhoto>`select * from property_photos where property_id = ${source.id}`;
  for (const p of photos) {
    await sql`
      insert into property_photos (id, property_id, src, caption, category, uploaded_by)
      values (${crypto.randomUUID()}, ${id}, ${p.src}, ${p.caption}, ${p.category}, ${p.uploaded_by})
    `;
  }

  const jobs = await sql<Job>`select * from jobs where property_id = ${source.id} order by completed_at`;
  const jobMap = new Map<string, string>();
  for (const job of jobs) {
    const newJobId = crypto.randomUUID();
    jobMap.set(job.id, newJobId);
    await sql`
      insert into jobs (id, company_id, property_id, proposal_id, title, summary, completed_at)
      values (${newJobId}, ${companyId}, ${id}, ${null}, ${job.title}, ${job.summary}, ${job.completed_at})
    `;
  }
  if (jobMap.size > 0) {
    const specs = await sql<JobSpec>`
      select s.* from job_specs s
      join jobs j on j.id = s.job_id
      where j.property_id = ${source.id}
    `;
    for (const spec of specs) {
      const newJobId = jobMap.get(spec.job_id);
      if (!newJobId) continue;
      await sql`
        insert into job_specs (
          id, job_id, kind, label, value, location_note, manufacturer, product_name,
          warranty_years, warranty_terms, warranty_expires
        ) values (
          ${crypto.randomUUID()}, ${newJobId}, ${spec.kind}, ${spec.label}, ${spec.value},
          ${spec.location_note}, ${spec.manufacturer}, ${spec.product_name},
          ${spec.warranty_years}, ${spec.warranty_terms}, ${spec.warranty_expires}
        )
      `;
    }
  }

  const proposals = await sql<Proposal>`select * from proposals where property_id = ${source.id}`;
  for (const pr of proposals) {
    const newPrId = crypto.randomUUID();
    await sql`
      insert into proposals (
        id, company_id, property_id, template_id, share_token, title, status, cover_note, sent_at, accepted_at, created_by, scheduled_on, scheduled_note, payment_link, sales_emails, logo_src
      ) values (
        ${newPrId}, ${companyId}, ${id}, ${pr.template_id}, ${slugToken()},
        ${pr.title}, ${pr.status}, ${pr.cover_note}, ${pr.sent_at}, ${pr.accepted_at}, ${pr.created_by},
        ${pr.scheduled_on ?? null}, ${pr.scheduled_note ?? null}, ${pr.payment_link ?? null}, ${pr.sales_emails ?? null}, ${pr.logo_src ?? null}
      )
    `;
    const items = await sql<ProposalItem>`
      select * from proposal_items where proposal_id = ${pr.id} order by sort_order
    `;
    for (const item of items) {
      await sql`
        insert into proposal_items (
          id, proposal_id, sort_order, name, description, qty, unit, unit_price, unit_cost,
          included, optional, category, manufacturer, product_name, sku, color,
          location_note, warranty_years, warranty_terms, homeowner_note
        ) values (
          ${crypto.randomUUID()}, ${newPrId}, ${item.sort_order}, ${item.name}, ${item.description},
          ${num(item.qty)}, ${item.unit}, ${num(item.unit_price)}, ${item.unit_cost == null ? null : num(item.unit_cost)},
          ${Boolean(item.included)}, ${Boolean(item.optional)}, ${item.category},
          ${item.manufacturer}, ${item.product_name}, ${item.sku}, ${item.color},
          ${item.location_note}, ${item.warranty_years}, ${item.warranty_terms}, ${item.homeowner_note}
        )
      `;
    }
    const messages = await sql<ProposalMessage>`
      select * from proposal_messages where proposal_id = ${pr.id} order by created_at
    `;
    for (const m of messages) {
      await sql`
        insert into proposal_messages (id, proposal_id, author_role, author_name, body, created_at)
        values (${crypto.randomUUID()}, ${newPrId}, ${m.author_role}, ${m.author_name}, ${m.body}, ${m.created_at})
      `;
    }
  }

  return (await sql<Property>`select * from properties where id = ${id}`)[0]!;
}

export const listPriceBook = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const rows = ownerId
      ? await sql<PriceBookItem>`
          select * from price_book
          where company_id = ${company.id} and owner_id = ${ownerId}
          order by trade, slot, product_name
        `
      : await sql<PriceBookItem>`
          select * from price_book
          where company_id = ${company.id} and owner_id is null
          order by trade, slot, product_name
        `;
    return { role, items: rows.map(hydrateBook) };
  });

export const upsertPriceBookItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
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
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const product = data.product_name.trim();
    if (!product) throw new Error("Product name is required");
    const cost = data.cost.trim() === "" ? null : num(data.cost);
    const sell = data.sell.trim() === "" ? null : num(data.sell);
    const years = data.warranty_years.trim() === "" ? null : num(data.warranty_years);
    assertBookPrices({ slot: data.slot, product_name: product, cost, sell });
    const photo = parseBookPhoto(data.photo);
    const description = (data.description ?? "").trim() || null;
    // Never store a "cat:" category marker in price_book.trade (it is read by quote lines,
    // descriptions and source labels). A marker keeps the stored trade on update, or the
    // slot's normal trade on insert.
    let tradeToSave = data.trade;
    if (isCategoryMarkerTrade(data.trade)) {
      const slotTrade = SLOT_BY_ID[data.slot as BookSlotId]?.trade ?? "general";
      let existingTrade: string | null | undefined;
      if (data.id) {
        const existing = ownerId
          ? await sql<{ trade: string }>`
              select trade from price_book where id = ${data.id} and company_id = ${company.id} and owner_id = ${ownerId}
            `
          : await sql<{ trade: string }>`
              select trade from price_book where id = ${data.id} and company_id = ${company.id} and owner_id is null
            `;
        existingTrade = existing[0]?.trade ?? null;
      }
      tradeToSave = tradeForSave({ incoming: data.trade, existingTrade, slotTrade });
    }
    if (data.id) {
      if (ownerId) {
        await sql`
          update price_book set
            trade = ${tradeToSave},
            slot = ${data.slot},
            manufacturer = ${data.manufacturer.trim() || null},
            product_name = ${product},
            sku = ${data.sku.trim() || null},
            color = ${data.color.trim() || null},
            unit = ${data.unit.trim() || "ea"},
            cost = ${cost},
            sell = ${sell},
            warranty_years = ${years},
            warranty_terms = ${data.warranty_terms.trim() || null},
            description = ${description},
            photo = ${photo},
            updated_at = now()
          where id = ${data.id} and company_id = ${company.id} and owner_id = ${ownerId}
        `;
      } else {
        await sql`
          update price_book set
            trade = ${tradeToSave},
            slot = ${data.slot},
            manufacturer = ${data.manufacturer.trim() || null},
            product_name = ${product},
            sku = ${data.sku.trim() || null},
            color = ${data.color.trim() || null},
            unit = ${data.unit.trim() || "ea"},
            cost = ${cost},
            sell = ${sell},
            warranty_years = ${years},
            warranty_terms = ${data.warranty_terms.trim() || null},
            description = ${description},
            photo = ${photo},
            updated_at = now()
          where id = ${data.id} and company_id = ${company.id} and owner_id is null
        `;
      }
      return { id: data.id };
    }
    const id = crypto.randomUUID();
    await sql`
      insert into price_book (
        id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
        cost, sell, warranty_years, warranty_terms, description, photo, owner_id
      ) values (
        ${id}, ${company.id}, ${tradeToSave}, ${data.slot}, ${data.manufacturer.trim() || null},
        ${product}, ${data.sku.trim() || null}, ${data.color.trim() || null}, ${data.unit.trim() || "ea"},
        ${cost}, ${sell}, ${years}, ${data.warranty_terms.trim() || null}, ${description}, ${photo}, ${ownerId}
      )
    `;
    return { id };
  });

export const archivePriceBookItem = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) {
      await sql`
        update price_book set active = false, updated_at = now()
        where id = ${id} and company_id = ${company.id} and owner_id = ${ownerId}
      `;
    } else {
      await sql`
        update price_book set active = false, updated_at = now()
        where id = ${id} and company_id = ${company.id} and owner_id is null
      `;
    }
    return { ok: true as const };
  });

/**
 * R1.3: shop reassignment of a Materials product's work category.
 * Writes only price_book.work_category (plus updated_at), scoped to the company and,
 * for sales catalogs, the sales owner's rows. null clears it so the name rules apply again.
 * Never touches trade, slot, prices, names or active.
 */
export const setPriceBookWorkCategory = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { id: string; work_category: string | null }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const { updatePriceBookWorkCategory } = await import("./price-book-category");
    const result = await updatePriceBookWorkCategory(sql, {
      id: data.id,
      companyId: company.id,
      ownerId,
      workCategory: data.work_category,
    });
    return { ok: true as const, work_category: result.work_category };
  });

export const importPriceBookCsv = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((csv: string) => csv)
  .handler(async ({ context, data: csv }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const header = catalogHeaderFromCsv(csv);
    if (isCatalogCsvHeader(header)) {
      const catalog = parseCatalogCsv(csv);
      for (const row of catalog.products) {
        assertBookPrices(row);
        await sql`
          insert into price_book (
            id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
            cost, sell, warranty_years, warranty_terms, description, owner_id
          ) values (
            ${crypto.randomUUID()}, ${company.id}, ${row.trade}, ${row.slot}, ${row.manufacturer},
            ${row.product_name}, ${row.sku}, ${row.color}, ${row.unit},
            ${row.cost}, ${row.sell}, ${row.warranty_years}, ${row.warranty_terms}, ${row.description}, ${ownerId}
          )
        `;
      }
      const grouped = new Map<string, typeof catalog.kitLines>();
      for (const line of catalog.kitLines) {
        const key = `${line.work_id}::${line.sub_category}`;
        const list = grouped.get(key) ?? [];
        list.push(line);
        grouped.set(key, list);
      }
      for (const [key, lines] of grouped) {
        const splitAt = key.indexOf("::");
        const workId = key.slice(0, splitAt);
        const name = key.slice(splitAt + 2);
        const existing = ownerId
          ? await sql<{ id: string }>`
              select id from work_kits
              where company_id = ${company.id} and work_id = ${workId} and name = ${name} and owner_id = ${ownerId}
              limit 1
            `
          : await sql<{ id: string }>`
              select id from work_kits
              where company_id = ${company.id} and work_id = ${workId} and name = ${name} and owner_id is null
              limit 1
            `;
        let kitId = existing[0]?.id;
        if (kitId) {
          await sql`delete from work_kit_items where kit_id = ${kitId}`;
        } else {
          const max = ownerId
            ? await sql<{ n: number }>`
                select coalesce(max(sort_order), -1)::int as n
                from work_kits where company_id = ${company.id} and work_id = ${workId} and owner_id = ${ownerId}
              `
            : await sql<{ n: number }>`
                select coalesce(max(sort_order), -1)::int as n
                from work_kits where company_id = ${company.id} and work_id = ${workId} and owner_id is null
              `;
          kitId = crypto.randomUUID();
          await sql`
            insert into work_kits (id, company_id, work_id, name, sort_order, owner_id)
            values (${kitId}, ${company.id}, ${workId}, ${name}, ${(max[0]?.n ?? -1) + 1}, ${ownerId})
          `;
        }
        let order = 0;
        for (const line of lines) {
          await sql`
            insert into work_kit_items (id, kit_id, sort_order, name, description, qty, unit, slot, price)
            values (
              ${crypto.randomUUID()}, ${kitId}, ${order}, ${line.name}, ${line.description || null},
              ${line.qty || null}, ${line.unit || "ls"}, ${line.slot}, ${line.price}
            )
          `;
          order += 1;
        }
      }
      return { count: catalog.products.length + catalog.kitLines.length, kits: grouped.size };
    }
    const rows = parseBookCsv(csv);
    for (const row of rows) {
      await sql`
        insert into price_book (
          id, company_id, trade, slot, manufacturer, product_name, sku, color, unit,
          cost, sell, warranty_years, warranty_terms, description, owner_id
        ) values (
          ${crypto.randomUUID()}, ${company.id}, ${row.trade}, ${row.slot}, ${row.manufacturer},
          ${row.product_name}, ${row.sku}, ${row.color}, ${row.unit},
          ${row.cost}, ${row.sell}, ${row.warranty_years}, ${row.warranty_terms}, ${row.description ?? null}, ${ownerId}
        )
      `;
    }
    return { count: rows.length, kits: 0 };
  });

/** Collapse retired trade ids (porch → deck) and sync the billed category count. */
async function foldMergedTrades(sql: Sql, company: Company) {
  const raw = (company.trades ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const folded = parseTradeTokens(company.trades);
  if (raw.join(",") === folded.join(",")) return;
  const logos = parseTradeLogos(company.trade_logos);
  const kept: Record<string, string> = {};
  for (const [id, src] of Object.entries(logos)) {
    const canonical = canonicalTradeId(id);
    if (folded.includes(canonical) && !kept[canonical]) kept[canonical] = src;
  }
  const nextLogos = serializeTradeLogos(kept);
  await sql`
    update companies
    set trades = ${folded.join(",")},
        trade_logos = ${nextLogos}
    where id = ${company.id}
  `;
  company.trades = folded.join(",");
  company.trade_logos = nextLogos;
  const { syncShopCategoryQuantity } = await import("@/lib/housefile/stripe-shop.server");
  await syncShopCategoryQuantity(company.stripe_subscription_id, folded.length);
}

async function seedStarterKits(sql: Sql, companyId: string, workIds?: string[], ownerId: string | null = null) {
  const ids = (workIds === undefined ? Object.keys(KIT_SEEDS) : workIds).filter((id) => KIT_SEEDS[id]?.length);
  for (const workId of ids) {
    const seed = KIT_SEEDS[workId];
    if (!seed?.length) continue;
    const existing = ownerId
      ? await sql<{ c: number }>`
          select count(*)::int as c from work_kits
          where company_id = ${companyId} and work_id = ${workId} and owner_id = ${ownerId}
        `
      : await sql<{ c: number }>`
          select count(*)::int as c from work_kits
          where company_id = ${companyId} and work_id = ${workId} and owner_id is null
        `;
    const already = existing[0]?.c ?? 0;
    if (already > 0) {
      await seedMissingKits(sql, companyId, workId, seed, ownerId);
      continue;
    }
    let order = 0;
    for (const kit of seed) {
      const kitId = crypto.randomUUID();
      await sql`
        insert into work_kits (id, company_id, work_id, name, sort_order, owner_id)
        values (${kitId}, ${companyId}, ${workId}, ${kit.name}, ${order}, ${ownerId})
      `;
      order += 1;
      let lineOrder = 0;
      for (const line of kit.lines) {
        await sql`
          insert into work_kit_items (id, kit_id, sort_order, name, description, qty, unit, slot, price)
          values (
            ${crypto.randomUUID()}, ${kitId}, ${lineOrder}, ${line.name}, ${line.description},
            ${line.qty ?? null}, ${line.unit ?? "ls"}, ${line.slot ?? null}, ${null}
          )
        `;
        lineOrder += 1;
      }
    }
  }
}

async function seedMissingKits(
  sql: Sql,
  companyId: string,
  workId: string,
  seed: (typeof KIT_SEEDS)[string],
  ownerId: string | null = null,
) {
  if (!seed?.length) return;
  const names = ownerId
    ? await sql<{ name: string }>`
        select name from work_kits where company_id = ${companyId} and work_id = ${workId} and owner_id = ${ownerId}
      `
    : await sql<{ name: string }>`
        select name from work_kits where company_id = ${companyId} and work_id = ${workId} and owner_id is null
      `;
  const have = new Set(names.map((row) => row.name.trim().toLowerCase()));
  const missing = seed.filter((kit) => !have.has(kit.name.trim().toLowerCase()));
  if (!missing.length) return;
  const max = ownerId
    ? await sql<{ n: number }>`
        select coalesce(max(sort_order), -1)::int as n
        from work_kits where company_id = ${companyId} and work_id = ${workId} and owner_id = ${ownerId}
      `
    : await sql<{ n: number }>`
        select coalesce(max(sort_order), -1)::int as n
        from work_kits where company_id = ${companyId} and work_id = ${workId} and owner_id is null
      `;
  let order = (max[0]?.n ?? -1) + 1;
  for (const kit of missing) {
    const kitId = crypto.randomUUID();
    await sql`
      insert into work_kits (id, company_id, work_id, name, sort_order, owner_id)
      values (${kitId}, ${companyId}, ${workId}, ${kit.name}, ${order}, ${ownerId})
    `;
    order += 1;
    let lineOrder = 0;
    for (const line of kit.lines) {
      await sql`
        insert into work_kit_items (id, kit_id, sort_order, name, description, qty, unit, slot, price)
        values (
          ${crypto.randomUUID()}, ${kitId}, ${lineOrder}, ${line.name}, ${line.description},
          ${line.qty ?? null}, ${line.unit ?? "ls"}, ${line.slot ?? null}, ${null}
        )
      `;
      lineOrder += 1;
    }
  }
}

async function kitsForCompany(
  sql: Sql,
  companyId: string,
  workId?: string,
  ownerId: string | null = null,
): Promise<WorkKit[]> {
  const company = await sql<{ trades: string | null }>`
    select trades from companies where id = ${companyId} limit 1
  `;
  if (!ownerId) await seedStarterKits(sql, companyId, parseTradeTokens(company[0]?.trades));
  if (ownerId) {
    await sql`
      update work_kit_items i
      set slot = null
      from work_kits k
      where i.kit_id = k.id
        and k.company_id = ${companyId}
        and k.owner_id = ${ownerId}
        and i.slot = ${"gutter"}
        and (
          lower(i.name) like ${"%clean%"}
          or lower(i.name) like ${"%downspout%"}
        )
    `;
  } else {
    await sql`
      update work_kit_items i
      set slot = null
      from work_kits k
      where i.kit_id = k.id
        and k.company_id = ${companyId}
        and k.owner_id is null
        and i.slot = ${"gutter"}
        and (
          lower(i.name) like ${"%clean%"}
          or lower(i.name) like ${"%downspout%"}
        )
    `;
  }
  const kits = ownerId
    ? workId
      ? await sql<Omit<WorkKit, "items">>`
          select * from work_kits
          where company_id = ${companyId} and work_id = ${workId} and owner_id = ${ownerId}
          order by sort_order, name
        `
      : await sql<Omit<WorkKit, "items">>`
          select * from work_kits
          where company_id = ${companyId} and owner_id = ${ownerId}
          order by work_id, sort_order, name
        `
    : workId
      ? await sql<Omit<WorkKit, "items">>`
          select * from work_kits
          where company_id = ${companyId} and work_id = ${workId} and owner_id is null
          order by sort_order, name
        `
      : await sql<Omit<WorkKit, "items">>`
          select * from work_kits
          where company_id = ${companyId} and owner_id is null
          order by work_id, sort_order, name
        `;
  if (kits.length === 0) return [];
  const items: WorkKitItem[] = [];
  for (const kit of kits) {
    const rows = await sql<Omit<WorkKitItem, "photos"> & { photos: unknown }>`
      select * from work_kit_items where kit_id = ${kit.id} order by sort_order
    `;
    items.push(
      ...rows.map((row) => ({
        ...row,
        photos: parseKitPhotos(row.photos),
        price: parseKitPrice(row.price),
      })),
    );
  }
  const byKit = new Map<string, WorkKitItem[]>();
  for (const item of items) {
    const list = byKit.get(item.kit_id) ?? [];
    list.push(item);
    byKit.set(item.kit_id, list);
  }
  return kits.map((kit) => ({ ...kit, items: byKit.get(kit.id) ?? [] }));
}

export const listWorkKits = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input?: { workId?: string }) => input ?? {})
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const kits = await kitsForCompany(sql, company.id, data.workId, ownerId);
    return { role, kits };
  });

export const seedWorkKits = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    const workId = data.workId.trim();
    if (!KIT_SEEDS[workId]?.length) throw new Error("No starters for that category.");
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    await seedStarterKits(sql, company.id, [workId], ownerId);
    return { ok: true as const };
  });

export const saveWorkKit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      id?: string;
      workId: string;
      name: string;
      items: {
        name: string;
        description?: string;
        qty?: string;
        unit?: string;
        slot?: string;
        price?: string;
        photos?: string[];
      }[];
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) await copyOwnerCatalogToSales(sql, company.id, ownerId);
    const name = data.name.trim();
    if (!name) throw new Error("Name the sub-category.");
    const workId = data.workId.trim();
    if (!workId) throw new Error("Pick a work category.");
    let kitId = data.id;
    if (kitId) {
      const owned = ownerId
        ? await sql<{ id: string }>`
            select id from work_kits
            where id = ${kitId} and company_id = ${company.id} and owner_id = ${ownerId}
            limit 1
          `
        : await sql<{ id: string }>`
            select id from work_kits
            where id = ${kitId} and company_id = ${company.id} and owner_id is null
            limit 1
          `;
      if (!owned[0]) throw new Error("Kit not found");
      await sql`update work_kits set name = ${name}, work_id = ${workId} where id = ${kitId}`;
      await sql`delete from work_kit_items where kit_id = ${kitId}`;
    } else {
      const max = ownerId
        ? await sql<{ n: number }>`
            select coalesce(max(sort_order), -1)::int as n
            from work_kits where company_id = ${company.id} and work_id = ${workId} and owner_id = ${ownerId}
          `
        : await sql<{ n: number }>`
            select coalesce(max(sort_order), -1)::int as n
            from work_kits where company_id = ${company.id} and work_id = ${workId} and owner_id is null
          `;
      kitId = crypto.randomUUID();
      await sql`
        insert into work_kits (id, company_id, work_id, name, sort_order, owner_id)
        values (${kitId}, ${company.id}, ${workId}, ${name}, ${(max[0]?.n ?? -1) + 1}, ${ownerId})
      `;
    }
    let order = 0;
    for (const item of data.items) {
      const itemName = item.name.trim();
      if (!itemName) continue;
      await sql`
        insert into work_kit_items (id, kit_id, sort_order, name, description, qty, unit, slot, price, photos)
        values (
          ${crypto.randomUUID()}, ${kitId}, ${order}, ${itemName}, ${item.description?.trim() || null},
          ${item.qty?.trim() || null}, ${item.unit?.trim() || "ls"}, ${item.slot?.trim() || null},
          ${parseKitPrice(item.price)}, ${kitPhotosPayload(item.photos)}
        )
      `;
      order += 1;
    }
    return { id: kitId };
  });

export const deleteWorkKit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const ownerId = catalogOwnerId(role, context.userId);
    if (ownerId) {
      await sql`delete from work_kits where id = ${id} and company_id = ${company.id} and owner_id = ${ownerId}`;
    } else {
      await sql`delete from work_kits where id = ${id} and company_id = ${company.id} and owner_id is null`;
    }
    return { ok: true as const };
  });

export const listTeam = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    const members = await teamDirectoryForShop(sql, company);
    const salesCount = members.filter((m) => m.role === "sales").length;
    return {
      role,
      viewerUserId: context.userId,
      viewerEmail: (session?.email ?? "").trim().toLowerCase(),
      primaryOwnerUserId: company.user_id,
      members,
      extraSeats: num(company.extra_seats),
      seatCap: num(company.extra_seats),
      salesCount,
    };
  });

export const addTeamMember = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { email: string; role?: ShopRole }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can add the sales team.");
    const email = data.email.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Need a real email");
    const inviteRole = normalizeTeamRole(data.role);
    // Co-Owners (role "owner") never use a paid sales seat; only "sales" is capped.
    const result = await addTeamMemberRecord(sql, company, { email, role: inviteRole });
    if (!result.ok) {
      return {
        ok: false as const,
        already: false as const,
        needSeat: true as const,
        emailed: false as const,
        upgraded: false as const,
        memberRole: "sales" as ShopRole,
      };
    }
    if (result.status === "already") {
      return {
        ok: true as const,
        already: true as const,
        needSeat: false as const,
        emailed: false as const,
        upgraded: false as const,
        memberRole: result.memberRole,
      };
    }
    if (result.memberRole === "sales" && result.userId) {
      await copyOwnerCatalogToSales(sql, company.id, result.userId);
    }
    const emailed = result.sendInvite
      ? await sendTeamInvite(email, company.name, result.memberRole)
      : false;
    return {
      ok: true as const,
      already: false as const,
      needSeat: false as const,
      emailed,
      upgraded: result.status === "upgraded",
      memberRole: result.memberRole,
    };
  });

async function requireOwnedSalesMember(
  sql: Sql,
  companyId: string,
  memberId: string,
): Promise<{ id: string; email: string; user_id: string | null }> {
  const rows = await sql<{ id: string; email: string; user_id: string | null }>`
    select id, email, user_id from company_members
    where id = ${memberId} and company_id = ${companyId} and role = ${"sales"}
    limit 1
  `;
  if (!rows[0]) throw new Error("That salesperson is not on this shop.");
  return rows[0];
}

async function sendSalesInvite(email: string, shopName: string): Promise<boolean> {
  return sendTeamInvite(email, shopName, "sales");
}

async function sendTeamInvite(email: string, shopName: string, role: ShopRole): Promise<boolean> {
  try {
    const { deliverSalesWelcomeEmail } = await import("./mail");
    await deliverSalesWelcomeEmail({ to: email, shopName, role });
    return true;
  } catch (err) {
    console.error("[mail] team invite failed", err);
    return false;
  }
}

export const resendTeamInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { memberId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can resend invites.");
    // Sales seats (claimed or not, as before) or an unclaimed Co-Owner invite.
    const member = await teamMemberForResend(sql, company, data.memberId);
    const emailed = await sendTeamInvite(member.email, company.name, member.memberRole);
    if (!emailed) throw new Error("The invite did not send. Try again.");
    return { ok: true as const, emailed: true as const };
  });

export const updateTeamMemberEmail = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { memberId: string; email: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can change a sales seat email.");
    const member = await requireOwnedSalesMember(sql, company.id, data.memberId);
    const email = data.email.trim().toLowerCase();
    if (!isMail(email)) throw new Error("Need a real email");
    if (email === member.email.trim().toLowerCase()) {
      const emailed = await sendSalesInvite(email, company.name);
      return { ok: true as const, emailed, unchanged: true as const };
    }
    const taken = await sql<{ id: string }>`
      select id from company_members
      where company_id = ${company.id} and lower(email) = ${email} and id <> ${member.id}
      limit 1
    `;
    if (taken[0]) throw new Error("That email already has a seat on this shop.");
    const userId = await userIdForEmail(sql, email);
    await sql`
      update company_members
      set email = ${email}, user_id = ${userId}
      where id = ${member.id} and company_id = ${company.id} and role = ${"sales"}
    `;
    if (userId) await copyOwnerCatalogToSales(sql, company.id, userId);
    const emailed = await sendSalesInvite(email, company.name);
    return { ok: true as const, emailed, unchanged: false as const };
  });

export const removeTeamMember = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { memberId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can remove a sales seat.");
    // Sales seats or Co-Owners; never yourself, the shop creator, or the last owner.
    const removed = await removeTeamMemberRecord(
      sql,
      company,
      { userId: context.userId, email: session?.email },
      data.memberId,
    );
    return { ok: true as const, memberRole: removed.memberRole };
  });

export const approveProposal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company, role } = await requirePaidShop(sql, context.userId, session?.email);
    if (role !== "owner") throw new Error("Only the owner can approve a quote.");
    const rows = await sql<Proposal>`
      select * from proposals where id = ${id} and company_id = ${company.id} limit 1
    `;
    if (!rows[0]) throw new Error("Proposal not found");
    const items = await sql<ProposalItem>`select * from proposal_items where proposal_id = ${id}`;
    for (const item of items) {
      if (item.unit_cost == null || !item.product_name) continue;
      await sql`
        update price_book
        set cost = coalesce(cost, ${num(item.unit_cost)}),
            sell = coalesce(sell, ${num(item.unit_price)}),
            updated_at = now()
        where company_id = ${company.id}
          and owner_id is null
          and product_name = ${item.product_name}
          and coalesce(manufacturer, '') = coalesce(${item.manufacturer}, '')
          and cost is null
      `;
    }
    await sql`
      update proposals
      set status = ${"sent"}, sent_at = now()
      where id = ${id}
    `;
    await sql`update properties set invite_status = ${"sent"} where id = ${rows[0].property_id}`;
    const proposal = (await sql<Proposal>`select * from proposals where id = ${id}`)[0]!;
    const property = (await sql<Property>`select * from properties where id = ${proposal.property_id}`)[0]!;
    let emailed = false;
    try {
      const { deliverEstimateEmail } = await import("./mail");
      const letter = await deliverEstimateEmail({
        property,
        proposal,
        company,
        items,
        salesReps: await salesRepsForProposal(sql, proposal),
      });
      await recordProposalSend(sql, proposal, items, letter);
      emailed = true;
    } catch (err) {
      console.error("[mail] estimate send after approval failed", err);
    }
    await notifyEstimateReview(
      sql,
      proposal,
      `${company.name} sent ${proposal.title} for review.`,
      "file",
      [property.homeowner_email],
    );
    return { ok: true as const, emailed };
  });

export const sendEstimateToHomeowner = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: EstimateSendInput) => parseEstimateSendInput(input))
  .handler(async ({ context, data }) => {
    const { proposalId, resend, attemptId } = data;
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${proposalId} and company_id = ${company.id} limit 1
    `;
    const proposal = rows[0];
    if (!proposal) throw new Error("Proposal not found");
    assertEstimateSendable(proposal.status, resend);
    const property = (await sql<Property>`select * from properties where id = ${proposal.property_id}`)[0];
    if (!property) throw new Error("House not found");
    const { sendFailureReason } = await import("@/lib/auth/resend-http");
    try {
      const { deliverEstimateEmail } = await import("./mail");
      const { newIdempotencyKey } = await import("@/lib/auth/resend-http");
      const items = await sql<ProposalItem>`select * from proposal_items where proposal_id = ${proposal.id} order by sort_order`;
      const letter = await deliverEstimateEmail({
        property,
        proposal,
        company,
        items,
        salesReps: await salesRepsForProposal(sql, proposal),
        // One key per click: retries of this attempt reuse it, a deliberate re-send gets a new one.
        idempotencyKey: newIdempotencyKey(estimateIdempotencyScope(proposal.id), attemptId),
      });
      await recordProposalSend(sql, proposal, items, letter);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const stack = err instanceof Error ? err.stack : undefined;
      console.error(
        `[mail] estimate send failed proposal=${proposal.id} resend=${resend}: ${message}`,
        stack ?? "",
      );
      throw new Error(`Could not email the estimate: ${sendFailureReason(err)}. Write ${LEGAL_EMAIL}.`);
    }
    await notifyEstimateReview(
      sql,
      proposal,
      `${company.name} sent ${proposal.title} for review.`,
      "file",
      [property.homeowner_email],
    );
    await sql`
      update proposals set status = ${"sent"}, sent_at = coalesce(sent_at, now()) where id = ${proposal.id}
    `;
    await sql`update properties set invite_status = ${"sent"} where id = ${property.id}`;
    return { ok: true as const, emailed: property.homeowner_email, resent: resend };
  });

export const deleteProposal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${id} and company_id = ${company.id} limit 1
    `;
    const proposal = rows[0];
    if (!proposal) throw new Error("Proposal not found");
    await sql`update jobs set proposal_id = null where proposal_id = ${proposal.id}`;
    await sql`delete from proposals where id = ${proposal.id} and company_id = ${company.id}`;
    return { ok: true as const, propertyId: proposal.property_id };
  });

/**
 * "Duplicate as new draft": copies a proposal (title, cover note, template,
 * cover photo, logo, payment link, salespeople, and every line item) into a
 * new draft with a fresh share link, so a sent estimate can be reused.
 */
export const duplicateProposal = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const rows = await sql<Proposal>`
      select * from proposals where id = ${id} and company_id = ${company.id} limit 1
    `;
    const src = rows[0];
    if (!src) throw new Error("Proposal not found");
    const newId = crypto.randomUUID();
    await withTransaction(async (tx) => {
      await tx`
        insert into proposals (
          id, company_id, property_id, template_id, share_token, title, status, cover_note, sent_at,
          created_by, payment_link, sales_emails, cover_photo_src, logo_src
        ) values (
          ${newId}, ${company.id}, ${src.property_id}, ${src.template_id}, ${slugToken()},
          ${src.title}, ${"draft"}, ${src.cover_note}, ${null},
          ${context.userId}, ${src.payment_link ?? null}, ${src.sales_emails ?? null},
          ${src.cover_photo_src ?? null}, ${src.logo_src ?? null}
        )
      `;
      const items = await tx<ProposalItem>`
        select * from proposal_items where proposal_id = ${src.id} order by sort_order
      `;
      for (const item of items) {
        await tx`
          insert into proposal_items (
            id, proposal_id, sort_order, name, description, qty, unit, unit_price, unit_cost,
            included, optional, category, manufacturer, product_name, sku, color,
            location_note, warranty_years, warranty_terms, option_id
          ) values (
            ${crypto.randomUUID()}, ${newId}, ${item.sort_order}, ${item.name}, ${item.description},
            ${num(item.qty)}, ${item.unit}, ${num(item.unit_price)}, ${item.unit_cost == null ? null : num(item.unit_cost)},
            ${Boolean(item.included)}, ${Boolean(item.optional)}, ${item.category},
            ${item.manufacturer}, ${item.product_name}, ${item.sku}, ${item.color},
            ${item.location_note}, ${item.warranty_years}, ${item.warranty_terms}, ${item.option_id ?? null}
          )
        `;
      }
    });
    return { id: newId };
  });

export const adoptSampleHouse = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    const existing = await sql<Property>`
      select * from properties
      where company_id = ${company.id} and address_line = ${"142 Maple Street"}
      limit 1
    `;
    if (existing[0]) return { propertyId: existing[0].id, already: true as const };
    const source = await sql<Property>`select * from properties where id = ${"prop_maple"} limit 1`;
    if (!source[0]) throw new Error("Sample house is not available");
    const cloned = await cloneProperty(sql, source[0], company.id);
    return { propertyId: cloned.id, already: false as const };
  });

export const claimInvite = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const rows = await sql<Property>`
      select * from properties where invite_token = ${token} or share_token = ${token} limit 1
    `;
    if (!rows[0]) throw new Error("Invitation not found");
    if (rows[0].homeowner_user_id && rows[0].homeowner_user_id !== context.userId) {
      throw new Error(CLAIMED_ADDRESS_MESSAGE);
    }
    const claimed = await findClaimedByOther(sql, {
      addressLine: rows[0].address_line,
      zip: rows[0].zip,
      userId: context.userId,
      exceptPropertyId: rows[0].id,
    });
    assertAddressAvailable(claimed);
    if (session?.email) {
      await bindHomeownerByEmail(sql, context.userId, session.email);
    }
    await sql`
      update properties
      set homeowner_user_id = ${context.userId}, invite_status = ${"claimed"}
      where id = ${rows[0].id}
        and (homeowner_user_id is null or homeowner_user_id = ${context.userId})
    `;
    await ensureHomeownerProfile(sql, context.userId);
    const updated = (await sql<Property>`select * from properties where id = ${rows[0].id}`)[0]!;
    return loadHouse(sql, updated);
  });

export const getMyHouses = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    if (session?.email) {
      await bindHomeownerByEmail(sql, context.userId, session.email);
    }
    const properties = await sql<HomeownerHouse>`
      select p.*,
        c.name as company_name,
        (select count(*)::int from property_facts f where f.property_id = p.id) as fact_count,
        (select count(*)::int from property_photos ph where ph.property_id = p.id) as photo_count,
        (select count(*)::int from jobs j where j.property_id = p.id) as job_count,
        (select count(*)::int from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised')) as open_proposal_count,
        (select ph.src from property_photos ph where ph.property_id = p.id and ph.category not like 'line:%' order by case when ph.category = 'exterior' then 0 else 1 end, ph.created_at desc limit 1) as cover_src,
        (select j.title from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_title,
        (select j.completed_at from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_at,
        (select pr.title from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_title,
        (select pr.share_token from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_token
      from properties p
      join companies c on c.id = p.company_id
      where p.homeowner_user_id = ${context.userId}
      order by p.is_primary_residence desc, p.created_at desc
    `;
    return {
      houses: properties.map((p) => ({
        ...listRowFromCounts(p),
        company_name: p.company_name,
        open_title: p.open_title,
        open_token: p.open_token,
      })),
    };
  });

async function attachRfpQuote(
  sql: Sql,
  token: string,
  companyId: string,
  proposalId: string,
  property: Property,
) {
  const rows = await sql<Rfp>`select * from rfps where share_token = ${token} limit 1`;
  const rfp = rows[0];
  if (!rfp || rfp.status !== "open") return;
  await sql`
    insert into rfp_quotes (id, rfp_id, company_id, proposal_id)
    values (${crypto.randomUUID()}, ${rfp.id}, ${companyId}, ${proposalId})
    on conflict (rfp_id, company_id) do update set proposal_id = excluded.proposal_id
  `;
  if (!rfp.property_id) {
    await sql`update rfps set property_id = ${property.id} where id = ${rfp.id}`;
  }
}

async function attachNamedWorkInvite(
  sql: Sql,
  token: string,
  company: Company,
  property: Property,
  proposalId: string,
) {
  const invite = (
    await sql<FileWorkInvite>`
      select * from file_work_invites where share_token = ${token} limit 1
    `
  )[0];
  if (!invite || invite.status === "closed") return;
  const source = (
    await sql<Property>`select * from properties where id = ${invite.property_id} limit 1`
  )[0];
  if (source && !sameAddress(source, property)) return;
  await sql`
    update file_work_invites
    set status = ${"quoted"},
        shop_name = coalesce(shop_name, ${company.name})
    where id = ${invite.id}
  `;
}

async function canWriteFile(sql: Sql, userId: string, propertyId: string): Promise<Property | null> {
  const owned = await sql<Property>`
    select * from properties where id = ${propertyId} and homeowner_user_id = ${userId} limit 1
  `;
  if (owned[0]) return owned[0];
  const portfolio = await sql<Property>`
    select p.*
    from properties p
    join portfolio_properties pp on pp.property_id = p.id
    join portfolios pf on pf.id = pp.portfolio_id
    where p.id = ${propertyId} and pf.user_id = ${userId} and pf.paid_at is not null
    limit 1
  `;
  if (portfolio[0]) return portfolio[0];
  const staff = await sql<Property>`
    select p.*
    from properties p
    join portfolio_properties pp on pp.property_id = p.id
    join portfolio_members m on m.portfolio_id = pp.portfolio_id
    join portfolios pf on pf.id = pp.portfolio_id
    where p.id = ${propertyId}
      and m.user_id = ${userId}
      and pf.paid_at is not null
    limit 1
  `;
  return staff[0] ?? null;
}

function shopCoversAddress(
  shop: { city: string | null; state: string | null; zip: string | null },
  job: { city: string; state: string; zip: string },
) {
  const shopZip = (shop.zip ?? "").trim().slice(0, 5);
  const jobZip = job.zip.trim().slice(0, 5);
  if (shopZip && jobZip && shopZip === jobZip) return true;
  const shopCity = (shop.city ?? "").trim().toLowerCase();
  const jobCity = job.city.trim().toLowerCase();
  const shopState = (shop.state ?? "").trim().toLowerCase();
  const jobState = job.state.trim().toLowerCase();
  if (shopCity && jobCity && shopCity === jobCity && (!shopState || !jobState || shopState === jobState)) {
    return true;
  }
  return Boolean(shopZip.length === 5 && jobZip.length === 5 && shopZip.slice(0, 3) === jobZip.slice(0, 3));
}

async function knownProvidersForProperty(sql: Sql, property: Property): Promise<KnownProvider[]> {
  const jobs = await sql<{ company_id: string; title: string; completed_at: string }>`
    select company_id, title, completed_at from jobs where property_id = ${property.id}
  `;
  const estimates = await shopEstimatesAtAddress(sql, property);
  const by = new Map<string, { lastWork: string; lastAt: string }>();
  for (const job of jobs) {
    const prev = by.get(job.company_id);
    if (!prev || job.completed_at > prev.lastAt) {
      by.set(job.company_id, { lastWork: job.title, lastAt: job.completed_at });
    }
  }
  for (const pr of estimates) {
    if (pr.status === "draft" || pr.status === "pending") continue;
    const at = pr.accepted_at || pr.sent_at || pr.created_at;
    const prev = by.get(pr.company_id);
    if (!prev || at > prev.lastAt) {
      by.set(pr.company_id, { lastWork: pr.title, lastAt: at });
    }
  }
  const ids = [...by.keys()].filter((id) => id && id !== HOUSEHOLD_COMPANY);
  if (!ids.length) return [];
  const shops: Company[] = [];
  for (const id of ids) {
    const rows = await sql<Company>`select * from companies where id = ${id} limit 1`;
    if (rows[0]) shops.push(rows[0]);
  }
  return shops
    .map((shop) => {
      const hit = by.get(shop.id);
      if (!hit) return null;
      return {
        companyId: shop.id,
        name: shop.name,
        phone: shop.phone,
        email: shop.email,
        logo_src: shop.logo_src,
        lastWork: hit.lastWork,
        lastAt: hit.lastAt,
      } satisfies KnownProvider;
    })
    .filter((row): row is KnownProvider => Boolean(row))
    .sort((a, b) => (a.lastAt < b.lastAt ? 1 : -1));
}

async function shopEstimatesAtAddress(sql: Sql, property: Property): Promise<ProposalListRow[]> {
  const zip5 = property.zip.trim().slice(0, 5);
  const rows = await sql<ProposalListRow & { shop_zip: string }>`
    select pr.*, shop_p.address_line, shop_p.homeowner_name, shop_p.zip as shop_zip,
      t.name as template_name, t.trade as template_trade
    from properties shop_p
    join proposals pr on pr.property_id = shop_p.id
    left join templates t on t.id = pr.template_id
    where left(trim(shop_p.zip), 5) = ${zip5}
      and shop_p.company_id <> ${HOUSEHOLD_COMPANY}
      and pr.status not in (${"draft"}, ${"pending"})
    order by pr.created_at desc
  `;
  return rows.filter((row) =>
    sameAddress({ address_line: row.address_line, zip: row.shop_zip }, property),
  );
}

async function workInvitesForProperty(sql: Sql, propertyId: string) {
  return sql<FileWorkInvite>`
    select * from file_work_invites
    where property_id = ${propertyId}
    order by created_at desc
  `;
}

export const startHomeownerPlan = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((plan: HomeownerPlan) => plan)
  .handler(async ({ context, data: plan }) => {
    const sql = await getSql();
    await sql`
      insert into homeowner_profiles (user_id, plan, status)
      values (${context.userId}, ${plan}, ${"active"})
      on conflict (user_id) do update set plan = excluded.plan, status = ${"active"}
    `;
    const rows = await sql<HomeownerProfile>`
      select * from homeowner_profiles where user_id = ${context.userId}
    `;
    return rows[0]!;
  });

export const getHomeownerAccount = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const rows = await sql<HomeownerProfile>`
      select * from homeowner_profiles where user_id = ${context.userId} limit 1
    `;
    const rfps = await sql<Rfp>`
      select * from rfps where user_id = ${context.userId} order by created_at desc
    `;
    return { profile: rows[0] ?? null, rfps };
  });

export const createRfp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      houseToken?: string;
      workId: string;
      title: string;
      body: string;
      budget?: string;
      addressLine?: string;
      city?: string;
      state?: string;
      zip?: string;
      homeownerName?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    if (!WORK_BY_ID[data.workId]) throw new Error("Pick a trade.");
    const title = data.title.trim();
    const body = data.body.trim();
    if (title.length < 4) throw new Error("Name the job in a sentence.");
    if (body.length < 12) throw new Error("Tell the shops what you need.");

    let property: Property | null = null;
    if (data.houseToken) {
      const found = await sql<Property>`
        select * from properties where share_token = ${data.houseToken} or invite_token = ${data.houseToken} limit 1
      `;
      property = found[0] ?? null;
    }
    const onFile = property ? await canWriteFile(sql, context.userId, property.id) : null;
    if (property && !onFile && property.homeowner_user_id && property.homeowner_user_id !== context.userId) {
      throw new Error(CLAIMED_ADDRESS_MESSAGE);
    }
    if (property && !property.homeowner_user_id && !onFile) {
      assertAddressAvailable(
        await findClaimedByOther(sql, {
          addressLine: property.address_line,
          zip: property.zip,
          userId: context.userId,
          exceptPropertyId: property.id,
        }),
      );
      await sql`
        update properties set homeowner_user_id = ${context.userId}, invite_status = ${"claimed"}
        where id = ${property.id}
      `;
      property.homeowner_user_id = context.userId;
    }

    let profile = (
      await sql<HomeownerProfile>`select * from homeowner_profiles where user_id = ${context.userId} limit 1`
    )[0];
    if (!profile) {
      await sql`
        insert into homeowner_profiles (user_id, plan, status)
        values (${context.userId}, ${"basic"}, ${"active"})
        on conflict (user_id) do nothing
      `;
      profile = (
        await sql<HomeownerProfile>`select * from homeowner_profiles where user_id = ${context.userId} limit 1`
      )[0]!;
    }
    const propertyPro = property
      ? Boolean(
          (
            await sql<PropertyPlan>`
              select * from property_plans where property_id = ${property.id} and tier = ${"pro"} limit 1
            `
          )[0],
        )
      : false;
    const isPro = profile.plan === "plus" || propertyPro;
    const office = property
      ? await sql<{ ok: number }>`
          select 1 as ok
          from portfolio_properties pp
          join portfolios pf on pf.id = pp.portfolio_id
          left join portfolio_members m
            on m.portfolio_id = pf.id and m.user_id = ${context.userId}
          where pp.property_id = ${property.id}
            and pf.paid_at is not null
            and (pf.user_id = ${context.userId} or m.user_id = ${context.userId})
          limit 1
        `
      : [];
    const asOffice = Boolean(office[0]);
    const isCommercial = property?.property_type === "commercial";
    if (isCommercial && !isPro && !asOffice) {
      throw new Error("Commercial properties require a Pro account or Portfolio to Request Estimates.");
    }

    const address = (property?.address_line || data.addressLine || "").trim();
    const city = (property?.city || data.city || "").trim();
    const state = (property?.state || data.state || "").trim();
    const zip = (property?.zip || data.zip || "").trim();
    if (address.length < 3) throw new Error("Need the job address.");
    const name =
      data.homeownerName?.trim() ||
      property?.homeowner_name ||
      session?.email?.split("@")[0] ||
      "Homeowner";

    const id = crypto.randomUUID();
    const token = slugToken();
    await sql`
      insert into rfps (
        id, share_token, user_id, property_id, work_id, title, body, budget,
        address_line, city, state, zip, homeowner_name, status
      ) values (
        ${id}, ${token}, ${context.userId}, ${property?.id ?? null}, ${data.workId},
        ${title}, ${body}, ${data.budget?.trim() || null},
        ${address}, ${city || "—"}, ${state || "—"}, ${zip || "—"}, ${name}, ${"open"}
      )
    `;
    return (await sql<Rfp>`select * from rfps where id = ${id}`)[0]!;
  });

export const listMarketRfps = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const trades = parseTradeTokens(company.trades);
    const named = await namedWorkForShop(sql, company, session?.email);
    if (trades.length === 0) {
      return { rfps: [], leads: named, trades, area: { city: company.city, zip: company.zip } };
    }
    const offered = new Set(trades.map((id) => canonicalTradeId(id)));
    const rows = await sql<Rfp>`
      select * from rfps where status = ${"open"} order by created_at desc limit 80
    `;
    const byTrade = rows.filter((r) => offered.has(canonicalTradeId(r.work_id)));
    const matched = byTrade.filter((r) =>
      shopCoversAddress(company, { city: r.city, state: r.state, zip: r.zip }),
    );
    return { rfps: matched, leads: named, trades, area: { city: company.city, zip: company.zip } };
  });

export const getRfpByToken = createServerFn({ method: "GET" })
  .validator((token: string) => token)
  .handler(async ({ data: token }) => {
    const sql = await getSql();
    const rows = await sql<Rfp>`select * from rfps where share_token = ${token} limit 1`;
    if (!rows[0]) throw new Error("Request not found");
    const quotes = await sql<RfpQuote>`
      select q.id, q.rfp_id, q.company_id, q.proposal_id, q.created_at,
        c.name as company_name, pr.title as proposal_title, pr.share_token as proposal_token,
        pr.status as proposal_status
      from rfp_quotes q
      join companies c on c.id = q.company_id
      join proposals pr on pr.id = q.proposal_id
      where q.rfp_id = ${rows[0].id}
      order by q.created_at desc
    `;
    const house = rows[0].property_id
      ? (await sql<Property>`select * from properties where id = ${rows[0].property_id}`)[0] ?? null
      : null;
    return { rfp: rows[0], quotes, houseToken: house?.share_token ?? null };
  });

export const closeRfp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const rows = await sql<Rfp>`select * from rfps where share_token = ${token} limit 1`;
    if (!rows[0] || rows[0].user_id !== context.userId) throw new Error("Request not found");
    await sql`update rfps set status = ${"closed"} where id = ${rows[0].id}`;
    return { ok: true as const };
  });

function renewsOn(cadence: "monthly" | "annual") {
  const d = new Date();
  if (cadence === "annual") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d.toISOString().slice(0, 10);
}

async function seedMaintenance(sql: Sql, propertyId: string) {
  const existing = await sql<{ title: string }>`
    select title from maintenance_tasks where property_id = ${propertyId}
  `;
  let removed: { title: string }[] = [];
  try {
    removed = await sql<{ title: string }>`
      select title from maintenance_removed where property_id = ${propertyId}
    `;
  } catch {
    removed = [];
  }
  const start = new Date();
  for (const item of missingMaintenanceItems(
    existing.map((row) => row.title),
    removed.map((row) => row.title),
  )) {
    await sql`
      insert into maintenance_tasks (id, property_id, title, system_name, cadence, due_on)
      values (
        ${crypto.randomUUID()}, ${propertyId}, ${item.title}, ${item.system}, ${item.cadence},
        ${nextDue(item.cadence, start)}
      )
    `;
  }
}

export const getHousehold = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    if (session?.email) await bindHomeownerByEmail(sql, context.userId, session.email);
    await sql`
      update property_plans
      set status = ${"lapsed"}
      where status = ${"complimentary"}
        and complimentary_until is not null
        and complimentary_until < current_date
        and property_id in (
          select id from properties where homeowner_user_id = ${context.userId}
        )
    `;
    await sql`
      update property_plans pp
      set tier = ${"standard"}
      from properties p
      where pp.property_id = p.id
        and p.homeowner_user_id = ${context.userId}
        and pp.tier = ${"pro"}
        and exists (
          select 1
          from properties p2
          join property_plans pp2 on pp2.property_id = p2.id
          where p2.homeowner_user_id = p.homeowner_user_id
            and lower(trim(p2.address_line)) = lower(trim(p.address_line))
            and pp2.tier = ${"standard"}
        )
    `;
    await sql`
      update homeowner_profiles
      set plan = ${"basic"}
      where user_id = ${context.userId}
        and plan = ${"plus"}
        and not exists (
          select 1
          from property_plans pp
          join properties p on p.id = pp.property_id
          where p.homeowner_user_id = ${context.userId}
            and pp.tier = ${"pro"}
        )
    `;
    const profileRow = (
      await sql<HomeownerProfile>`select * from homeowner_profiles where user_id = ${context.userId} limit 1`
    )[0] ?? null;
    const profile = profileRow ? asHomeownerProfile(profileRow) : null;
    const houses = await sql<HomeownerHouse>`
      select p.*,
        c.name as company_name,
        (select count(*)::int from property_facts f where f.property_id = p.id) as fact_count,
        (select count(*)::int from property_photos ph where ph.property_id = p.id) as photo_count,
        (select count(*)::int from jobs j where j.property_id = p.id) as job_count,
        (select count(*)::int from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised')) as open_proposal_count,
        (select ph.src from property_photos ph where ph.property_id = p.id and ph.category not like 'line:%' order by case when ph.category = 'exterior' then 0 else 1 end, ph.created_at desc limit 1) as cover_src,
        (select j.title from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_title,
        (select j.completed_at from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_at,
        (select pr.title from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_title,
        (select pr.share_token from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_token
      from properties p
      join companies c on c.id = p.company_id
      where p.homeowner_user_id = ${context.userId}
      order by p.is_primary_residence desc, p.created_at desc
    `;
    const plans = await sql<PropertyPlan>`
      select pp.* from property_plans pp
      join properties p on p.id = pp.property_id
      where p.homeowner_user_id = ${context.userId}
    `;
    const openTasks = await sql<{ property_id: string; due_on: string }>`
      select t.property_id, t.due_on from maintenance_tasks t
      join properties p on p.id = t.property_id
      where p.homeowner_user_id = ${context.userId} and t.completed_at is null
    `;
    const horizon = new Date();
    horizon.setDate(horizon.getDate() + 14);
    const dueBy = new Map<string, number>();
    for (const t of openTasks) {
      if (new Date(t.due_on) <= horizon) {
        dueBy.set(t.property_id, (dueBy.get(t.property_id) ?? 0) + 1);
      }
    }
    const planBy = new Map(plans.map((p) => [p.property_id, p]));
    const listed = houses
      .map((h) => ({
        ...listRowFromCounts(h),
        company_name: h.company_name,
        open_title: h.open_title,
        open_token: h.open_token,
        plan: planBy.get(h.id) ?? null,
        dueSoon: dueBy.get(h.id) ?? 0,
      }))
      .sort((a, b) => Number(b.is_primary_residence) - Number(a.is_primary_residence));
    return {
      profile,
      houses: collapseSameAddress(listed),
      ownedHouses: listed,
    };
  });

export const createHomeProperty = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      addressLine: string;
      city: string;
      state: string;
      zip: string;
      cadence: "monthly" | "annual";
      tier: "standard" | "pro";
      name?: string;
      email?: string;
      useAccountEmail?: boolean;
      propertyType?: "residential" | "commercial";
      organizationName?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const address = data.addressLine.trim();
    if (address.length < 3) throw new Error("Need the street address.");
    await sql`
      insert into homeowner_profiles (user_id, plan, status)
      values (${context.userId}, ${"basic"}, ${"active"})
      on conflict (user_id) do nothing
    `;
    const mine = await sql<Property>`
      select * from properties
      where homeowner_user_id = ${context.userId}
      order by created_at desc
    `;
    const alreadyMine = mine.find((row) =>
      claimedAddressMatch(row, { address_line: address, zip: data.zip }),
    );
    if (alreadyMine) {
      if (data.propertyType === "commercial") {
        await sql`
          update properties
          set property_type = ${"commercial"},
              organization_name = coalesce(${data.organizationName?.trim().slice(0, 160) || null}, organization_name)
          where id = ${alreadyMine.id} and homeowner_user_id = ${context.userId}
        `;
      }
      return { propertyId: alreadyMine.id };
    }
    assertAddressAvailable(
      await findClaimedByOther(sql, {
        addressLine: address,
        zip: data.zip,
        userId: context.userId,
      }),
    );
    const id = crypto.randomUUID();
    const name = data.name?.trim() || session?.email?.split("@")[0] || "Homeowner";
    const accountEmail = session?.email?.trim().toLowerCase() ?? "";
    const typedEmail = data.email?.trim().toLowerCase() ?? "";
    const email =
      data.useAccountEmail !== false
        ? accountEmail || typedEmail
        : typedEmail || accountEmail;
    if (!email.includes("@")) throw new Error("Need an email for this Property Record.");
    const hasPrimary = mine.some((row) => asBool(row.is_primary_residence));
    await sql`
      insert into properties (
        id, company_id, share_token, invite_token, invite_status,
        address_line, city, state, zip, homeowner_name, homeowner_email, homeowner_user_id,
        is_primary_residence, property_type, organization_name
      ) values (
        ${id}, ${HOUSEHOLD_COMPANY}, ${slugToken()}, ${slugToken()}, ${"claimed"},
        ${address}, ${data.city.trim() || "—"}, ${data.state.trim() || "GA"}, ${data.zip.trim() || "—"},
        ${name}, ${email}, ${context.userId},
        ${!hasPrimary},
        ${data.propertyType === "commercial" ? "commercial" : "residential"},
        ${data.propertyType === "commercial" ? data.organizationName?.trim().slice(0, 160) || null : null}
      )
    `;
    await sql`
      insert into property_plans (property_id, cadence, tier, status, renews_on)
      values (${id}, ${data.cadence}, ${data.tier}, ${"active"}, ${renewsOn(data.cadence)})
    `;
    await seedMaintenance(sql, id);
    return { propertyId: id };
  });

export const updateHomeProperty = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { propertyId: string; addressLine: string; city: string; state: string; zip: string }) =>
      input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const address = data.addressLine.trim();
    if (address.length < 3) throw new Error("Need the street address.");
    const city = data.city.trim();
    const state = data.state.trim().toUpperCase();
    const zip = data.zip.trim();
    if (!city) throw new Error("Need the city.");
    if (!state) throw new Error("Need the state.");
    if (!zip) throw new Error("Need the ZIP.");
    assertAddressAvailable(
      await findClaimedByOther(sql, {
        addressLine: address,
        zip,
        userId: context.userId,
        exceptPropertyId: data.propertyId,
      }),
    );
    const rows = await sql<{ id: string }>`
      update properties
      set address_line = ${address},
          city = ${city},
          state = ${state},
          zip = ${zip}
      where id = ${data.propertyId} and homeowner_user_id = ${context.userId}
      returning id
    `;
    if (!rows[0]) throw new Error("Property not found");
    return { ok: true as const, propertyId: rows[0].id };
  });

export const removeHomeProperty = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = (
      await sql<Property>`
        select * from properties
        where id = ${data.propertyId} and homeowner_user_id = ${context.userId}
        limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const remaining = await sql<{ c: number }>`
      select count(*)::int as c from properties where homeowner_user_id = ${context.userId}
    `;
    if (num(remaining[0]?.c) <= 1) {
      throw new Error("This is the only house on this account. Cancel the plan in billing.");
    }
    if (property.company_id === HOUSEHOLD_COMPANY) {
      await sql`delete from properties where id = ${property.id} and homeowner_user_id = ${context.userId}`;
    } else {
      await sql`
        update properties
        set homeowner_user_id = null, is_primary_residence = false
        where id = ${property.id} and homeowner_user_id = ${context.userId}
      `;
    }
    return { ok: true as const };
  });

export const setPrimaryResidence = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = (
      await sql<Property>`
        select * from properties
        where id = ${data.propertyId} and homeowner_user_id = ${context.userId}
        limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    await sql`
      update properties
      set is_primary_residence = false
      where homeowner_user_id = ${context.userId}
        and is_primary_residence = true
        and id <> ${property.id}
    `;
    await sql`
      update properties
      set is_primary_residence = true
      where id = ${property.id} and homeowner_user_id = ${context.userId}
    `;
    return { ok: true as const, propertyId: property.id };
  });

/** Standard → Pro on an existing Property Record. Photos, jobs, and shops stay. */
export const upgradeHomePropertyToPro = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = (
      await sql<Property>`
        select * from properties
        where id = ${data.propertyId} and homeowner_user_id = ${context.userId}
        limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const plan = (
      await sql<PropertyPlan>`
        select * from property_plans where property_id = ${property.id} limit 1
      `
    )[0];
    const cadence: "monthly" | "annual" = plan?.cadence === "annual" ? "annual" : "monthly";
    if (plan?.tier === "pro") {
      return { propertyId: property.id, cadence, alreadyPro: true as const };
    }
    const addressKey = property.address_line.trim().toLowerCase();
    await sql`
      update property_plans pp
      set tier = ${"pro"}, status = ${"active"}
      from properties p
      where pp.property_id = p.id
        and p.homeowner_user_id = ${context.userId}
        and lower(trim(p.address_line)) = ${addressKey}
    `;
    const stillMissing = (
      await sql<PropertyPlan>`
        select * from property_plans where property_id = ${property.id} limit 1
      `
    )[0];
    if (!stillMissing) {
      await sql`
        insert into property_plans (property_id, cadence, tier, status, renews_on)
        values (${property.id}, ${cadence}, ${"pro"}, ${"active"}, ${renewsOn(cadence)})
      `;
    }
    await sql`
      insert into homeowner_profiles (user_id, plan, status)
      values (${context.userId}, ${"plus"}, ${"active"})
      on conflict (user_id) do update set plan = ${"plus"}, status = ${"active"}
    `;
    return { propertyId: property.id, cadence, alreadyPro: false as const };
  });

export const getHomeRecord = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where id = ${id} and homeowner_user_id = ${context.userId} limit 1
    `;
    if (!rows[0]) throw new Error("Property not found");
    await seedMaintenance(sql, id);
    const house = await loadHouse(sql, rows[0]);
    const plan = (
      await sql<PropertyPlan>`select * from property_plans where property_id = ${id} limit 1`
    )[0] ?? null;
    const tasks = (await sql<MaintenanceTask>`
      select * from maintenance_tasks where property_id = ${id}
      order by completed_at nulls first, due_on
    `).map(asMaintenanceTask);
    const transferRow = (
      await sql<PropertyTransfer>`
        select * from property_transfers
        where property_id = ${id} and status = ${"pending"}
        order by created_at desc limit 1
      `
    )[0] ?? null;
    const transfer = transferRow
      ? {
          to_email: transferRow.to_email,
          token: transferRow.confirmed_at ? transferRow.token : null,
          awaiting_confirm: !transferRow.confirmed_at,
          from_email: transferRow.from_email ?? rows[0].homeowner_email,
          confirm_expires_at: transferRow.confirm_expires_at ?? null,
        }
      : null;
    const workInvites = await workInvitesForProperty(sql, id);
    const shopEstimates = await shopEstimatesAtAddress(sql, rows[0]);
    const knownProviders = await knownProvidersForProperty(sql, rows[0]);
    return { house, plan, tasks, transfer, workInvites, shopEstimates, knownProviders };
  });

export const completeMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { taskId: string; notes?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const task = (
      await sql<MaintenanceTask & { homeowner_user_id: string; cadence: string }>`
        select t.*, p.homeowner_user_id from maintenance_tasks t
        join properties p on p.id = t.property_id
        where t.id = ${data.taskId} limit 1
      `
    )[0];
    if (!task || task.homeowner_user_id !== context.userId) throw new Error("Task not found");
    await sql`
      update maintenance_tasks
      set completed_at = now(),
          notes = ${data.notes?.trim() || task.notes},
          scheduled_on = null,
          scheduled_note = null
      where id = ${task.id}
    `;
    const nextCadence = scheduleCadence(task.cadence);
    await sql`
      insert into maintenance_tasks (id, property_id, title, system_name, cadence, due_on, notes, alert_on)
      values (
        ${crypto.randomUUID()}, ${task.property_id}, ${task.title}, ${task.system_name}, ${nextCadence},
        ${nextDue(nextCadence)}, ${task.notes}, ${task.alert_on !== false}
      )
    `;
    return { ok: true as const };
  });

export const addHomeMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      propertyId: string;
      title: string;
      system: string;
      cadence: string;
      notes?: string;
      alertOn?: boolean;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = (
      await sql<Property>`
        select * from properties where id = ${data.propertyId} and homeowner_user_id = ${context.userId} limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const title = data.title.trim();
    if (!title) throw new Error("Name the checklist item.");
    const system = data.system.trim() || "Custom";
    if (!isCadence(data.cadence)) throw new Error("Pick how often this comes due.");
    const cadence = scheduleCadence(data.cadence);
    const notes = data.notes?.trim() || null;
    const alertOn = data.alertOn !== false;
    const existing = (
      await sql<{ id: string }>`
        select id from maintenance_tasks
        where property_id = ${property.id} and lower(title) = ${title.toLowerCase()} and completed_at is null
        limit 1
      `
    )[0];
    if (existing) throw new Error("That item is already on this checklist.");
    await sql`delete from maintenance_removed where property_id = ${property.id} and lower(title) = ${title.toLowerCase()}`;
    await sql`
      insert into maintenance_tasks (id, property_id, title, system_name, cadence, due_on, notes, alert_on)
      values (
        ${crypto.randomUUID()}, ${property.id}, ${title}, ${system}, ${cadence},
        ${nextDue(cadence)}, ${notes}, ${alertOn}
      )
    `;
    return { ok: true as const };
  });

export const updateHomeMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { taskId: string; notes?: string; cadence?: string; alertOn?: boolean }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const task = (
      await sql<MaintenanceTask & { homeowner_user_id: string }>`
        select t.*, p.homeowner_user_id
        from maintenance_tasks t
        join properties p on p.id = t.property_id
        where t.id = ${data.taskId} and t.completed_at is null
        limit 1
      `
    )[0];
    if (!task || task.homeowner_user_id !== context.userId) throw new Error("Task not found");
    if (data.cadence !== undefined && !isCadence(data.cadence)) {
      throw new Error("Pick day, week, month, or quarter.");
    }
    const notes = data.notes !== undefined ? data.notes.trim() || null : task.notes;
    const cadence = data.cadence !== undefined ? scheduleCadence(data.cadence) : task.cadence;
    const alertOn = data.alertOn !== undefined ? data.alertOn : task.alert_on !== false;
    const dueOn =
      data.cadence !== undefined && cadence !== task.cadence ? nextDue(scheduleCadence(data.cadence)) : task.due_on;
    await sql`
      update maintenance_tasks
      set notes = ${notes},
          cadence = ${cadence},
          alert_on = ${alertOn},
          due_on = ${dueOn}
      where id = ${task.id}
    `;
    return { ok: true as const };
  });

export const removeHomeMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { taskId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const task = (
      await sql<MaintenanceTask & { homeowner_user_id: string }>`
        select t.*, p.homeowner_user_id
        from maintenance_tasks t
        join properties p on p.id = t.property_id
        where t.id = ${data.taskId} limit 1
      `
    )[0];
    if (!task || task.homeowner_user_id !== context.userId) throw new Error("Task not found");
    await sql`
      insert into maintenance_removed (property_id, title)
      values (${task.property_id}, ${task.title})
      on conflict (property_id, title) do update set removed_at = now()
    `;
    await sql`delete from maintenance_tasks where id = ${task.id}`;
    return { ok: true as const };
  });

export const addPortfolioMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      propertyId: string;
      title: string;
      system: string;
      cadence: string;
      notes?: string;
      alertOn?: boolean;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const property = (
      await sql<Property>`
        select p.*
        from properties p
        join portfolio_properties pp on pp.property_id = p.id
        where p.id = ${data.propertyId} and pp.portfolio_id = ${portfolio.id}
        limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const title = data.title.trim();
    if (!title) throw new Error("Name the checklist item.");
    const system = data.system.trim() || "Custom";
    if (!isCadence(data.cadence)) throw new Error("Pick how often this comes due.");
    const cadence = scheduleCadence(data.cadence);
    const notes = data.notes?.trim() || null;
    const alertOn = data.alertOn !== false;
    const existing = (
      await sql<{ id: string }>`
        select id from maintenance_tasks
        where property_id = ${property.id} and lower(title) = ${title.toLowerCase()} and completed_at is null
        limit 1
      `
    )[0];
    if (existing) throw new Error("That item is already on this checklist.");
    await sql`delete from maintenance_removed where property_id = ${property.id} and lower(title) = ${title.toLowerCase()}`;
    await sql`
      insert into maintenance_tasks (id, property_id, title, system_name, cadence, due_on, notes, alert_on)
      values (
        ${crypto.randomUUID()}, ${property.id}, ${title}, ${system}, ${cadence},
        ${nextDue(cadence)}, ${notes}, ${alertOn}
      )
    `;
    return { ok: true as const };
  });

export const updatePortfolioMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { taskId: string; notes?: string; cadence?: string; alertOn?: boolean }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const task = (
      await sql<MaintenanceTask>`
        select t.*
        from maintenance_tasks t
        join portfolio_properties pp on pp.property_id = t.property_id
        where t.id = ${data.taskId} and pp.portfolio_id = ${portfolio.id} and t.completed_at is null
        limit 1
      `
    )[0];
    if (!task) throw new Error("Task not found");
    if (data.cadence !== undefined && !isCadence(data.cadence)) {
      throw new Error("Pick day, week, month, or quarter.");
    }
    const notes = data.notes !== undefined ? data.notes.trim() || null : task.notes;
    const cadence = data.cadence !== undefined ? scheduleCadence(data.cadence) : task.cadence;
    const alertOn = data.alertOn !== undefined ? data.alertOn : task.alert_on !== false;
    const dueOn =
      data.cadence !== undefined && cadence !== task.cadence ? nextDue(scheduleCadence(data.cadence)) : task.due_on;
    await sql`
      update maintenance_tasks
      set notes = ${notes},
          cadence = ${cadence},
          alert_on = ${alertOn},
          due_on = ${dueOn}
      where id = ${task.id}
    `;
    return { ok: true as const };
  });

export const removePortfolioMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { taskId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const task = (
      await sql<MaintenanceTask>`
        select t.*
        from maintenance_tasks t
        join portfolio_properties pp on pp.property_id = t.property_id
        where t.id = ${data.taskId} and pp.portfolio_id = ${portfolio.id}
        limit 1
      `
    )[0];
    if (!task) throw new Error("Task not found");
    await sql`
      insert into maintenance_removed (property_id, title)
      values (${task.property_id}, ${task.title})
      on conflict (property_id, title) do update set removed_at = now()
    `;
    await sql`delete from maintenance_tasks where id = ${task.id}`;
    return { ok: true as const };
  });

function transferAddress(property: Property) {
  return `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
}

function transferCode() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 900000;
  return String(100000 + n);
}

function publicOrigin() {
  return (process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(/\/+$/, "");
}

async function sendTransferConfirmMail(input: {
  to: string;
  name: string;
  address: string;
  toEmail: string;
  confirmToken: string;
  code: string;
}) {
  const { deliverTransferConfirmEmail } = await import("./mail");
  await deliverTransferConfirmEmail({
    to: input.to,
    name: input.name,
    address: input.address,
    toEmail: input.toEmail,
    confirmUrl: `${publicOrigin()}/transfer/confirm/${input.confirmToken}`,
    code: input.code,
  });
}

async function sendTransferClaimMail(input: {
  to: string;
  address: string;
  fromName: string;
  claimToken: string;
}) {
  const { deliverTransferClaimEmail } = await import("./mail");
  await deliverTransferClaimEmail({
    to: input.to,
    address: input.address,
    fromName: input.fromName,
    claimUrl: `${publicOrigin()}/claim/${input.claimToken}`,
  });
}

export const startPropertyTransfer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; toEmail: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const property = (
      await sql<Property>`
        select * from properties where id = ${data.propertyId} and homeowner_user_id = ${context.userId} limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const email = data.toEmail.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Need the new owner's email.");
    const fromEmail = session?.email?.trim().toLowerCase() || property.homeowner_email.trim().toLowerCase();
    if (!fromEmail.includes("@")) {
      throw new Error("Sign in with the email on this Property Record so we can send the confirm transfer email.");
    }
    if (email === fromEmail) {
      throw new Error("Use a different email for the new owner.");
    }
    const existing = (
      await sql<PropertyTransfer>`
        select * from property_transfers
        where property_id = ${property.id} and status = ${"pending"}
        order by created_at desc limit 1
      `
    )[0];
    if (existing?.confirmed_at) {
      throw new Error("A transfer is already waiting on the new owner.");
    }
    const confirmToken = slugToken() + slugToken();
    const code = transferCode();
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000).toISOString();
    if (existing && !existing.confirmed_at) {
      await sql`
        update property_transfers
        set to_email = ${email},
            from_email = ${fromEmail},
            confirm_token = ${confirmToken},
            confirm_code = ${code},
            confirm_expires_at = ${expiresAt},
            confirmed_at = null,
            token = ${slugToken()}
        where id = ${existing.id}
      `;
    } else {
      await sql`
        insert into property_transfers (
          id, property_id, from_user_id, to_email, reason, token, status,
          confirm_token, confirm_code, confirm_expires_at, from_email
        )
        values (
          ${crypto.randomUUID()}, ${property.id}, ${context.userId}, ${email}, ${"transfer"}, ${slugToken()}, ${"pending"},
          ${confirmToken}, ${code}, ${expiresAt}, ${fromEmail}
        )
      `;
    }
    await sendTransferConfirmMail({
      to: fromEmail,
      name: property.homeowner_name || session?.email || "there",
      address: transferAddress(property),
      toEmail: email,
      confirmToken,
      code,
    });
    return { awaitingConfirm: true as const, toEmail: email, fromEmail };
  });

export const confirmPropertyTransfer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId?: string; confirmToken?: string; code?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const code = data.code?.replace(/\s+/g, "").trim() ?? "";
    const confirmToken = data.confirmToken?.trim() ?? "";
    let row: PropertyTransfer | undefined;
    if (confirmToken) {
      row = (
        await sql<PropertyTransfer>`
          select * from property_transfers
          where confirm_token = ${confirmToken} and status = ${"pending"}
          limit 1
        `
      )[0];
    } else if (data.propertyId && code) {
      row = (
        await sql<PropertyTransfer>`
          select * from property_transfers
          where property_id = ${data.propertyId}
            and from_user_id = ${context.userId}
            and status = ${"pending"}
          order by created_at desc limit 1
        `
      )[0];
    }
    if (!row) throw new Error("Transfer not found");
    const property = (
      await sql<Property>`
        select * from properties where id = ${row.property_id} and homeowner_user_id = ${context.userId} limit 1
      `
    )[0];
    if (!property) throw new Error("Sign in as the current owner to confirm this transfer.");
    if (row.confirmed_at) {
      return { token: row.token, toEmail: row.to_email, already: true as const };
    }
    if (row.confirm_expires_at && new Date(row.confirm_expires_at).getTime() < Date.now()) {
      throw new Error("That confirm email expired. Create the transfer link again.");
    }
    if (code) {
      if (!row.confirm_code || code !== row.confirm_code) {
        throw new Error("That code does not match the confirm transfer email.");
      }
    } else if (!confirmToken || confirmToken !== row.confirm_token) {
      throw new Error("Open the confirm transfer email, or enter the code from it.");
    }
    const claimToken = slugToken();
    await sql`
      update property_transfers
      set confirmed_at = now(),
          token = ${claimToken},
          confirm_code = null
      where id = ${row.id}
    `;
    const fromName = property.homeowner_name?.trim() || session?.email || "The current owner";
    try {
      await sendTransferClaimMail({
        to: row.to_email,
        address: transferAddress(property),
        fromName,
        claimToken,
      });
    } catch (err) {
      console.error("[transfer] claim email failed", err);
    }
    return { token: claimToken, toEmail: row.to_email, already: false as const };
  });

export const getTransferConfirm = createServerFn({ method: "GET" })
  .middleware([optionalAuthMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const row = (
      await sql<PropertyTransfer>`
        select * from property_transfers where confirm_token = ${token} and status = ${"pending"} limit 1
      `
    )[0];
    if (!row) throw new Error("Confirm link not found");
    const property = (
      await sql<Property>`
        select * from properties where id = ${row.property_id} limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const expired = Boolean(row.confirm_expires_at && new Date(row.confirm_expires_at).getTime() < Date.now());
    return {
      toEmail: row.to_email,
      address: transferAddress(property),
      confirmed: Boolean(row.confirmed_at),
      expired,
      isOwner: Boolean(context.userId && property.homeowner_user_id === context.userId),
      signedIn: Boolean(context.userId),
      propertyId: property.id,
    };
  });

export const getTransferClaim = createServerFn({ method: "GET" })
  .middleware([optionalAuthMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const row = (
      await sql<PropertyTransfer>`
        select * from property_transfers where token = ${token} limit 1
      `
    )[0];
    if (!row) throw new Error("Transfer not found");
    const property = (
      await sql<Property>`
        select * from properties where id = ${row.property_id} limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    return {
      toEmail: row.to_email,
      address: transferAddress(property),
      status: row.status,
      confirmed: Boolean(row.confirmed_at),
      signedIn: Boolean(context.userId),
      signedInEmail: context.email,
    };
  });

export const claimPropertyTransfer = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const rows = await sql<PropertyTransfer>`
      select * from property_transfers where token = ${token} and status = ${"pending"} limit 1
    `;
    if (!rows[0]) throw new Error("Transfer not found");
    if (!rows[0].confirmed_at) {
      throw new Error("The current owner still needs to confirm this transfer from their email.");
    }
    const mine = session?.email?.toLowerCase();
    if (!mine) {
      throw new Error("Sign in with the email this Property Record was sent to.");
    }
    if (mine !== rows[0].to_email) {
      throw new Error("Sign in with the email this Property Record was sent to.");
    }
    await sql`
      update properties
      set homeowner_user_id = ${context.userId},
          homeowner_email = ${rows[0].to_email},
          invite_status = ${"claimed"}
      where id = ${rows[0].property_id}
    `;
    await sql`update property_transfers set status = ${"accepted"} where id = ${rows[0].id}`;
    return { propertyId: rows[0].property_id };
  });


export const getAccount = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const email = session?.email ?? null;

    const owned = await sql<{ id: string; name: string }>`
      select id, name from companies
      where user_id = ${context.userId} and id <> ${HOUSEHOLD_COMPANY}
      limit 1
    `;
    let shop: {
      id: string;
      name: string;
      role: "owner" | "sales";
      seats: number;
      categories: number;
    } | null = null;
    if (owned[0]) {
      const seats = await sql<{ c: number }>`
        select count(*)::int as c from company_members where company_id = ${owned[0].id}
      `;
      const company = await sql<{ trades: string | null }>`
        select trades from companies where id = ${owned[0].id} limit 1
      `;
      shop = {
        id: owned[0].id,
        name: owned[0].name,
        role: "owner",
        seats: num(seats[0]?.c),
        categories: parseTradeTokens(company[0]?.trades).length,
      };
    } else {
      const byUser = await sql<{ id: string; name: string; member_role: string; trades: string | null }>`
        select c.id, c.name, c.trades, m.role as member_role
        from company_members m
        join companies c on c.id = m.company_id
        where m.user_id = ${context.userId} and c.id <> ${HOUSEHOLD_COMPANY}
        limit 1
      `;
      if (byUser[0]) {
        const seats = await sql<{ c: number }>`
          select count(*)::int as c from company_members where company_id = ${byUser[0].id}
        `;
        shop = {
          id: byUser[0].id,
          name: byUser[0].name,
          role: byUser[0].member_role === "owner" ? "owner" : "sales",
          seats: num(seats[0]?.c),
          categories: parseTradeTokens(byUser[0].trades).length,
        };
      }
    }

    if (email) await bindHomeownerByEmail(sql, context.userId, email);
    const houses = await sql<{
      id: string;
      address_line: string;
      city: string;
      state: string;
      zip: string;
      cadence: string | null;
      tier: string | null;
      status: string | null;
      renews_on: string | null;
      is_primary_residence: boolean;
    }>`
      select p.id, p.address_line, p.city, p.state, p.zip, pp.cadence, pp.tier, pp.status, pp.renews_on, p.is_primary_residence
      from properties p
      left join property_plans pp on pp.property_id = p.id
      where p.homeowner_user_id = ${context.userId}
      order by p.is_primary_residence desc, p.created_at desc
    `;
    const quotes = shop
      ? await sql<{ c: number }>`
          select count(*)::int as c from proposals where company_id = ${shop.id}
        `
      : [{ c: 0 }];

    let portfolio: {
      id: string;
      name: string;
      paid_at: string | null;
      extra_slots: number;
      extra_seats: number;
      role: "owner" | "staff";
    } | null = null;
    const ownedPortfolio = (
      await sql<{
        id: string;
        name: string;
        paid_at: string | null;
        extra_slots: number;
        extra_seats: number;
      }>`
        select id, name, paid_at, extra_slots, extra_seats from portfolios where user_id = ${context.userId} limit 1
      `
    )[0];
    if (ownedPortfolio) {
      portfolio = { ...ownedPortfolio, extra_seats: num(ownedPortfolio.extra_seats), role: "owner" };
    } else {
      const byUser = (
        await sql<{
          id: string;
          name: string;
          paid_at: string | null;
          extra_slots: number;
          extra_seats: number;
          member_role: string;
        }>`
          select p.id, p.name, p.paid_at, p.extra_slots, p.extra_seats, m.role as member_role
          from portfolio_members m
          join portfolios p on p.id = m.portfolio_id
          where m.user_id = ${context.userId}
          limit 1
        `
      )[0];
      if (byUser) {
        portfolio = {
          id: byUser.id,
          name: byUser.name,
          paid_at: byUser.paid_at,
          extra_slots: byUser.extra_slots,
          extra_seats: num(byUser.extra_seats),
          role: byUser.member_role === "owner" ? "owner" : "staff",
        };
      }
    }
    const portfolioCount = portfolio
      ? await sql<{ c: number }>`
          select count(*)::int as c from portfolio_properties where portfolio_id = ${portfolio.id}
        `
      : [{ c: 0 }];

    const household = (
      await sql<HomeownerProfile>`
        select * from homeowner_profiles where user_id = ${context.userId} limit 1
      `
    )[0];
    await sql`
      update "user"
      set image = null
      where id = ${context.userId} and image like ${"data:%"}
    `;
    const authUser = (
      await sql<{ name: string | null; image: string | null }>`
        select name, image from "user" where id = ${context.userId} limit 1
      `
    )[0];
    const profile = await loadUserProfile(sql, context.userId, {
      email,
      name: household?.display_name ?? authUser?.name ?? null,
      image: authUser?.image && !authUser.image.startsWith("data:") ? authUser.image : null,
    });

    return {
      email,
      name: profile.displayName,
      profile,
      shop,
      quoteCount: num(quotes[0]?.c),
      houses: collapseAccountHouses(
        houses.map((h) => ({
          id: h.id,
          address: h.address_line,
          city: h.city,
          state: h.state,
          zip: h.zip,
          cadence: h.cadence,
          tier: h.tier,
          status: h.status,
          renewsOn: h.renews_on,
          isPrimaryResidence: asBool(h.is_primary_residence),
        })),
      ),
      portfolio: portfolio?.paid_at
        ? {
            id: portfolio.id,
            name: portfolio.name,
            houseCount: num(portfolioCount[0]?.c),
            extraSlots: num(portfolio.extra_slots),
            extraSeats: num(portfolio.extra_seats),
            role: portfolio.role,
          }
        : null,
    };
  });

function asUserProfile(
  row: UserProfileRow | undefined,
  fallback: { email: string | null; name: string | null; image: string | null; hats?: ProfileHat[] },
): UserProfile {
  const displayName =
    row?.display_name?.trim() || fallback.name?.trim() || fallback.email?.split("@")[0] || "You";
  return {
    userId: row?.user_id ?? "",
    slug: row?.slug ?? null,
    displayName,
    headline: row?.headline ?? "",
    bio: row?.bio ?? "",
    photoSrc: row?.photo_src || (fallback.image && !fallback.image.startsWith("data:") ? fallback.image : null) || null,
    email: fallback.email,
    hats: fallback.hats ?? [],
    website: row?.website ?? "",
    instagram: row?.instagram ?? "",
    facebook: row?.facebook ?? "",
    x: row?.x_url ?? "",
    linkedin: row?.linkedin ?? "",
    nextdoor: row?.nextdoor ?? "",
    youtube: row?.youtube ?? "",
  };
}

async function uniqueProfileSlug(sql: Sql, base: string, userId: string) {
  const root = profileSlugFromName(base);
  for (let i = 0; i < 12; i++) {
    const slug = i === 0 ? root : `${root}-${i + 1}`;
    const taken = await sql<{ user_id: string }>`
      select user_id from user_profiles where slug = ${slug} and user_id <> ${userId} limit 1
    `;
    const aliased = await sql<{ user_id: string }>`
      select user_id from profile_slug_aliases where slug = ${slug} and user_id <> ${userId} limit 1
    `;
    if (!taken[0] && !aliased[0]) return slug;
  }
  return `${root}-${slugToken().slice(0, 6)}`;
}

async function hatsForUser(sql: Sql, userId: string): Promise<ProfileHat[]> {
  const shop = await sql<{ id: string }>`
    select id from companies
    where user_id = ${userId} and id <> ${HOUSEHOLD_COMPANY}
    limit 1
  `;
  const shopMember = shop[0]
    ? []
    : await sql<{ id: string }>`
        select c.id
        from company_members m
        join companies c on c.id = m.company_id
        where m.user_id = ${userId} and c.id <> ${HOUSEHOLD_COMPANY}
        limit 1
      `;
  const houses = await sql<{ c: number }>`
    select count(*)::int as c from properties where homeowner_user_id = ${userId}
  `;
  const ownedOffice = await sql<{ id: string }>`
    select id from portfolios where user_id = ${userId} limit 1
  `;
  const officeMember = ownedOffice[0]
    ? []
    : await sql<{ id: string }>`
        select p.id
        from portfolio_members m
        join portfolios p on p.id = m.portfolio_id
        where m.user_id = ${userId}
        limit 1
      `;
  const found: ProfileHat[] = [];
  if ((houses[0]?.c ?? 0) > 0) found.push("homeowner");
  if (shop[0] || shopMember[0]) found.push("contractor");
  if (ownedOffice[0] || officeMember[0]) found.push("manager");
  return PROFILE_HAT_ORDER.filter((hat) => found.includes(hat));
}

async function loadUserProfile(
  sql: Sql,
  userId: string,
  fallback: { email: string | null; name: string | null; image: string | null; hats?: ProfileHat[] },
) {
  const row = (
    await sql<UserProfileRow>`select * from user_profiles where user_id = ${userId} limit 1`
  )[0];
  const hats = fallback.hats ?? (await hatsForUser(sql, userId));
  return asUserProfile(row, { ...fallback, hats });
}

export const updateUserProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      displayName: string;
      headline?: string;
      bio?: string;
      photoSrc?: string | null;
      website?: string;
      instagram?: string;
      facebook?: string;
      x?: string;
      linkedin?: string;
      nextdoor?: string;
      youtube?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const name = data.displayName.trim();
    if (name.length < 2) throw new Error("Add the name people should see.");
    if (name.length > 80) throw new Error("Keep the name under 80 characters.");
    const headline = (data.headline ?? "").trim();
    if (headline.length > 120) throw new Error("Keep the headline under 120 characters.");
    const bio = (data.bio ?? "").trim();
    if (bio.length > 600) throw new Error("Keep the bio under 600 characters.");
    const photo = data.photoSrc === undefined ? undefined : data.photoSrc;
    if (photo && photo.length > 500_000) throw new Error("That photo is too large. Try a smaller one.");
    const links = {
      website: normalizeHttpUrl(data.website ?? ""),
      instagram: normalizeHttpUrl(data.instagram ?? "", "instagram.com"),
      facebook: normalizeHttpUrl(data.facebook ?? "", "facebook.com"),
      x: normalizeHttpUrl(data.x ?? "", "x.com"),
      linkedin: normalizeHttpUrl(data.linkedin ?? "", "linkedin.com"),
      nextdoor: normalizeHttpUrl(data.nextdoor ?? "", "nextdoor.com"),
      youtube: normalizeHttpUrl(data.youtube ?? "", "youtube.com"),
    };
    const existing = (
      await sql<UserProfileRow>`select * from user_profiles where user_id = ${context.userId} limit 1`
    )[0];
    const nextSlug = await uniqueProfileSlug(sql, name, context.userId);
    const slug =
      existing?.slug && profileSlugFromName(existing.display_name || "") === nextSlug
        ? existing.slug
        : nextSlug;
    if (existing?.slug && existing.slug !== slug) {
      await sql`
        insert into profile_slug_aliases (slug, user_id)
        values (${existing.slug}, ${context.userId})
        on conflict (slug) do update set user_id = excluded.user_id
      `;
    }
    const photoSrc = photo === undefined ? (existing?.photo_src ?? null) : photo;
    await sql`
      insert into user_profiles (
        user_id, slug, display_name, headline, bio, photo_src,
        website, instagram, facebook, x_url, linkedin, nextdoor, youtube, updated_at
      ) values (
        ${context.userId}, ${slug}, ${name}, ${headline || null}, ${bio || null}, ${photoSrc},
        ${links.website || null}, ${links.instagram || null}, ${links.facebook || null},
        ${links.x || null}, ${links.linkedin || null}, ${links.nextdoor || null},
        ${links.youtube || null}, now()
      )
      on conflict (user_id) do update set
        slug = excluded.slug,
        display_name = excluded.display_name,
        headline = excluded.headline,
        bio = excluded.bio,
        photo_src = excluded.photo_src,
        website = excluded.website,
        instagram = excluded.instagram,
        facebook = excluded.facebook,
        x_url = excluded.x_url,
        linkedin = excluded.linkedin,
        nextdoor = excluded.nextdoor,
        youtube = excluded.youtube,
        updated_at = now()
    `;
    await sql`
      update "user"
      set name = ${name},
          image = case when image like ${"data:%"} then null else image end,
          "updatedAt" = now()
      where id = ${context.userId}
    `;
    await sql`
      update homeowner_profiles
      set display_name = ${name}
      where user_id = ${context.userId}
    `;
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    return loadUserProfile(sql, context.userId, {
      email: session?.email ?? null,
      name,
      image: photoSrc && !photoSrc.startsWith("data:") ? photoSrc : null,
    });
  });

export const getPublicProfile = createServerFn({ method: "GET" })
  .validator((slug: string) => slug)
  .handler(async ({ data: slug }) => {
    const sql = await getSql();
    const needle = slug.trim().toLowerCase();
    if (!needle) throw new Error("Profile not found");
    const direct = (
      await sql<UserProfileRow>`select * from user_profiles where slug = ${needle} limit 1`
    )[0];
    const aliased = direct
      ? undefined
      : (
          await sql<UserProfileRow>`
            select p.* from profile_slug_aliases a
            join user_profiles p on p.user_id = a.user_id
            where a.slug = ${needle}
            limit 1
          `
        )[0];
    const row = direct ?? aliased;
    if (!row?.slug) throw new Error("Profile not found");
    const hats = await hatsForUser(sql, row.user_id);
    const authUser = (
      await sql<{ email: string | null }>`
        select email from "user" where id = ${row.user_id} limit 1
      `
    )[0];
    const profile = asUserProfile(row, {
      email: authUser?.email ?? null,
      name: row.display_name,
      image: row.photo_src,
      hats,
    });
    return {
      slug: row.slug,
      displayName: profile.displayName,
      headline: profile.headline,
      bio: profile.bio,
      photoSrc: profile.photoSrc,
      email: profile.email,
      hats,
      links: filledSocials(profile),
    };
  });

export type AudienceHats = {
  contractor: boolean;
  manager: boolean;
  homeowner: boolean;
};

export type Audience = {
  signedIn: boolean;
  kind: "guest" | "homeowner" | "contractor" | "manager";
  paying: boolean;
  homePath: "/" | "/home" | "/app" | "/shop/open" | "/homeowner" | "/manage" | "/manage/open";
  hats: AudienceHats;
};

const EMPTY_HATS: AudienceHats = { contractor: false, manager: false, homeowner: false };

export const getAudience = createServerFn({ method: "GET" })
  .middleware([optionalAuthMiddleware])
  .handler(async ({ context }): Promise<Audience> => {
    const guest: Audience = {
      signedIn: false,
      kind: "guest",
      paying: false,
      homePath: "/",
      hats: EMPTY_HATS,
    };
    const userId = context.userId;
    if (!userId) return guest;
    try {
    const sql = await getSql();
    if (context.email) {
      const mail = context.email.trim().toLowerCase();
      await sql`
        update portfolio_members
        set user_id = ${userId}
        where lower(email) = ${mail}
          and (user_id is null or user_id = ${userId})
      `;
      await sql`
        update company_members
        set user_id = ${userId}
        where lower(email) = ${mail}
          and (user_id is null or user_id = ${userId})
      `;
    }
    const owned = await sql<Company>`
      select * from companies
      where user_id = ${userId} and id <> ${HOUSEHOLD_COMPANY}
      limit 1
    `;
    let member = owned[0]
      ? []
      : await sql<Company>`
          select c.*
          from company_members m
          join companies c on c.id = m.company_id
          where m.user_id = ${userId} and c.id <> ${HOUSEHOLD_COMPANY}
          limit 1
        `;
    if (!owned[0] && !member[0] && context.email) {
      const mail = context.email.trim().toLowerCase();
      member = await sql<Company>`
        select c.*
        from company_members m
        join companies c on c.id = m.company_id
        where lower(m.email) = ${mail} and c.id <> ${HOUSEHOLD_COMPANY}
        limit 1
      `;
      if (member[0]) {
        await sql`
          update company_members
          set user_id = ${userId}
          where company_id = ${member[0].id} and lower(email) = ${mail}
            and (user_id is null or user_id = ${userId})
        `;
      }
    }
    const shop = owned[0] ?? member[0] ?? null;
    const contractorPaying = Boolean(shop?.shop_paid_at);
    const ownedPortfolio = await sql<{ paid_at: string | null }>`
      select paid_at from portfolios where user_id = ${userId} limit 1
    `;
    const memberPortfolio = ownedPortfolio[0]
      ? []
      : await sql<{ paid_at: string | null }>`
          select p.paid_at
          from portfolio_members m
          join portfolios p on p.id = m.portfolio_id
          where m.user_id = ${userId}
          limit 1
        `;
    const portfolio = ownedPortfolio[0] ?? memberPortfolio[0] ?? null;
    const managerPaying = Boolean(portfolio?.paid_at);
    const plans = await sql<{ status: string }>`
      select pp.status
      from property_plans pp
      join properties p on p.id = pp.property_id
      where p.homeowner_user_id = ${userId}
    `;
    const houseCount = await sql<{ c: number }>`
      select count(*)::int as c from properties where homeowner_user_id = ${userId}
    `;
    const homeownerPaying =
      plans.some((p) => p.status === "active" || p.status === "paid" || p.status === "trialing") ||
      (houseCount[0]?.c ?? 0) > 0;
    const hats: AudienceHats = {
      contractor: contractorPaying,
      manager: managerPaying,
      homeowner: homeownerPaying,
    };

    if (contractorPaying) {
      return { signedIn: true, kind: "contractor", paying: true, homePath: "/app", hats };
    }
    if (managerPaying) {
      return { signedIn: true, kind: "manager", paying: true, homePath: "/manage", hats };
    }
    if (homeownerPaying) {
      return { signedIn: true, kind: "homeowner", paying: true, homePath: "/home", hats };
    }
    if (shop) {
      return { signedIn: true, kind: "contractor", paying: false, homePath: "/shop/open", hats };
    }
    if (portfolio) {
      return { signedIn: true, kind: "manager", paying: false, homePath: "/manage/open", hats };
    }
    return { signedIn: true, kind: "homeowner", paying: false, homePath: "/homeowner", hats };
    } catch {
      return { signedIn: true, kind: "guest", paying: false, homePath: "/", hats: EMPTY_HATS };
    }
  });

async function requirePaidPortfolio(
  sql: Sql,
  userId: string,
): Promise<{ portfolio: Portfolio; role: PortfolioRole }> {
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const session = await getSessionUser();
  const office = await portfolioFor(sql, userId, session?.email);
  if (!office.portfolio.paid_at) throw new Error("Open a portfolio to continue.");
  return office;
}

async function portfolioFor(
  sql: Sql,
  userId: string,
  email?: string | null,
): Promise<{ portfolio: Portfolio; role: PortfolioRole }> {
  const owned = await sql<Portfolio>`
    select * from portfolios where user_id = ${userId} limit 1
  `;
  if (owned[0]) {
    await ensurePortfolioOwnerMember(sql, owned[0], email);
    return { portfolio: asPortfolio(owned[0]), role: "owner" };
  }
  const byUser = await sql<(Portfolio & { member_role: string })>`
    select p.*, m.role as member_role
    from portfolio_members m
    join portfolios p on p.id = m.portfolio_id
    where m.user_id = ${userId}
    limit 1
  `;
  if (byUser[0]) {
    const { member_role, ...rest } = byUser[0];
    return {
      portfolio: asPortfolio(rest as Portfolio),
      role: member_role === "owner" ? "owner" : "staff",
    };
  }
  const normalized = email?.trim().toLowerCase() ?? "";
  if (normalized) {
    const byEmail = await sql<(Portfolio & { member_id: string; member_role: string })>`
      select p.*, m.id as member_id, m.role as member_role
      from portfolio_members m
      join portfolios p on p.id = m.portfolio_id
      where lower(m.email) = ${normalized}
      limit 1
    `;
    if (byEmail[0]) {
      await sql`update portfolio_members set user_id = ${userId} where id = ${byEmail[0].member_id}`;
      const { member_id: _id, member_role, ...rest } = byEmail[0];
      return {
        portfolio: asPortfolio(rest as Portfolio),
        role: member_role === "owner" ? "owner" : "staff",
      };
    }
  }
  throw new Error("Open a portfolio to continue.");
}

async function ensurePortfolioOwnerMember(sql: Sql, portfolio: Portfolio, email?: string | null) {
  const mail = (email || portfolio.email || `owner-${portfolio.id}@local`).trim().toLowerCase();
  await sql`
    insert into portfolio_members (id, portfolio_id, user_id, email, role)
    values (${crypto.randomUUID()}, ${portfolio.id}, ${portfolio.user_id}, ${mail}, ${"owner"})
    on conflict (portfolio_id, email) do update set user_id = excluded.user_id, role = ${"owner"}
  `;
}

function asPortfolio(row: Portfolio): Portfolio {
  return {
    ...row,
    extra_slots: num(row.extra_slots),
    extra_seats: num(row.extra_seats),
    included_count: num(row.included_count) || MANAGE_INCLUDED,
    phone: row.phone ?? null,
    email: row.email ?? null,
    logo_src: row.logo_src ?? null,
  };
}

function asMaintenanceTask(row: MaintenanceTask): MaintenanceTask {
  return {
    ...row,
    completed_at: row.completed_at ?? null,
    notes: row.notes ?? null,
    alert_on: row.alert_on !== false,
    scheduled_on: row.scheduled_on ?? null,
    scheduled_note: row.scheduled_note ?? null,
  };
}

type AcceptedEstimateRow = {
  id: string;
  title: string;
  share_token: string;
  accepted_at: string;
  property_id: string;
  address_line: string;
  city: string;
  state: string;
  zip: string;
  homeowner_name: string;
  company_name: string;
};

function estimateDateIso(value: string | null | undefined) {
  if (!value) return todayIso();
  return value.length >= 10 ? value.slice(0, 10) : todayIso();
}

function easternToday(from = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(from);
  const bag: Record<string, string> = {};
  for (const part of parts) if (part.type !== "literal") bag[part.type] = part.value;
  return `${bag.year}-${bag.month}-${bag.day}`;
}

function soldHoldDate(acceptedAt: string | null | undefined, scheduledOn?: string | null) {
  if (scheduledOn && scheduledOn.length >= 10) return scheduledOn.slice(0, 10);
  return acceptedAt ? estimateDateIso(acceptedAt) : easternToday();
}

async function shopScheduleFor(sql: Sql, companyId: string): Promise<ShopScheduleItem[]> {
  const rows = await sql<{
    id: string;
    title: string;
    address_line: string;
    city: string;
    state: string;
    zip: string;
    homeowner_name: string;
    accepted_at: string;
    scheduled_on: string | null;
    scheduled_note: string | null;
  }>`
    select pr.id, pr.title, pr.accepted_at, pr.scheduled_on, pr.scheduled_note,
      p.address_line, p.city, p.state, p.zip, p.homeowner_name
    from proposals pr
    join properties p on p.id = pr.property_id
    where pr.company_id = ${companyId}
      and pr.status = ${"accepted"}
      and pr.accepted_at is not null
    order by coalesce(pr.scheduled_on, pr.accepted_at) asc
  `;
  const sold: ShopScheduleItem[] = rows.map((row) => ({
    id: row.id,
    title: row.title,
    address_line: row.address_line,
    city: row.city,
    state: row.state,
    zip: row.zip,
    homeowner_name: row.homeowner_name,
    accepted_at: row.accepted_at,
    scheduled_on: soldHoldDate(row.accepted_at, row.scheduled_on),
    scheduled_note: row.scheduled_note,
  }));
  // Work orders land on the calendar on their own start date (and start time).
  // A sold estimate that has dated work orders is shown through those work
  // orders, so it is not listed twice.
  const workOrders = await workOrderScheduleFor(sql, companyId);
  const covered = new Set(workOrders.map((w) => w.id));
  return [...sold.filter((row) => !covered.has(row.id)), ...workOrders];
}

async function workOrderScheduleFor(sql: Sql, companyId: string): Promise<ShopScheduleItem[]> {
  type Row = {
    wo_id: string;
    proposal_id: string;
    number: number;
    status: string;
    start_date: string | null;
    start_time?: string | null;
    end_date: string | null;
    end_time?: string | null;
    assignee_email: string | null;
    assignee_name: string | null;
    visit_index: number | null;
    title: string;
    accepted_at: string | null;
    scheduled_note: string | null;
    address_line: string;
    city: string;
    state: string;
    zip: string;
    homeowner_name: string;
  };
  const base = `select w.id as wo_id, w.proposal_id, w.number, w.status, w.start_date, w.end_date, w.assignee_email,
      w.visit_index, pr.title, pr.accepted_at, pr.scheduled_note,
      p.address_line, p.city, p.state, p.zip, p.homeowner_name`;
  const from = ` from work_orders w
    join proposals pr on pr.id = w.proposal_id
    join properties p on p.id = w.property_id
    where w.company_id = $1 and w.status <> 'cancelled' and w.start_date is not null
    order by w.start_date, w.number`;
  let rows: Row[];
  try {
    rows = await sql.query<Row>(
      `${base}, w.start_time, w.end_time,
        (select sw.name from shop_workers sw where sw.company_id = w.company_id and lower(sw.email) = lower(w.assignee_email) limit 1) as assignee_name
      ${from}`,
      [companyId],
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/start_time/.test(msg)) throw err;
    rows = await sql.query<Row>(
      `${base},
        (select sw.name from shop_workers sw where sw.company_id = w.company_id and lower(sw.email) = lower(w.assignee_email) limit 1) as assignee_name
      ${from}`,
      [companyId],
    );
  }
  return rows.map((row) => ({
    id: row.proposal_id,
    kind: "work_order" as const,
    title: row.title,
    address_line: row.address_line,
    city: row.city,
    state: row.state,
    zip: row.zip,
    homeowner_name: row.homeowner_name,
    accepted_at: row.accepted_at ?? "",
    scheduled_on: String(row.start_date).slice(0, 10),
    scheduled_note: row.scheduled_note,
    work_order_id: row.wo_id,
    work_order_label: `WO-${String(row.number).padStart(4, "0")}`,
    start_time: row.start_time ? String(row.start_time).slice(0, 5) : null,
    end_date: row.end_date ? String(row.end_date).slice(0, 10) : null,
    end_time: row.end_time ? String(row.end_time).slice(0, 5) : null,
    assignee_email: row.assignee_email,
    assignee_name: row.assignee_name,
    work_order_status: row.status,
  }));
}

async function acceptedEstimatesForPortfolio(sql: Sql, portfolioId: string, propertyId?: string) {
  const rows = await sql<
    AcceptedEstimateRow & {
      shop_address: string;
      shop_zip: string;
      scheduled_on: string | null;
      scheduled_note: string | null;
    }
  >`
    select pr.id, pr.title, pr.share_token, pr.accepted_at, pr.scheduled_on, pr.scheduled_note,
      office_p.id as property_id,
      office_p.address_line, office_p.city, office_p.state, office_p.zip, office_p.homeowner_name,
      shop_p.address_line as shop_address, shop_p.zip as shop_zip,
      c.name as company_name
    from portfolio_properties pp
    join properties office_p on office_p.id = pp.property_id
    join properties shop_p on left(trim(shop_p.zip), 5) = left(trim(office_p.zip), 5)
    join proposals pr on pr.property_id = shop_p.id
    join companies c on c.id = pr.company_id
    where pp.portfolio_id = ${portfolioId}
      and pr.status = ${"accepted"}
      and pr.accepted_at is not null
      and c.id <> ${HOUSEHOLD_COMPANY}
    order by pr.accepted_at desc
  `;
  const seen = new Set<string>();
  const out: PortfolioAcceptedEstimate[] = [];
  for (const row of rows) {
    if (
      !sameAddress(
        { address_line: row.address_line, zip: row.zip },
        { address_line: row.shop_address, zip: row.shop_zip },
      )
    ) {
      continue;
    }
    if (propertyId && row.property_id !== propertyId) continue;
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    out.push({
      id: row.id,
      property_id: row.property_id,
      title: row.title,
      share_token: row.share_token,
      accepted_at: row.accepted_at,
      scheduled_on: row.scheduled_on,
      scheduled_note: row.scheduled_note,
      company_name: row.company_name,
      address_line: row.address_line,
      city: row.city,
      state: row.state,
      zip: row.zip,
      homeowner_name: row.homeowner_name,
    });
  }
  return out;
}

function ownersFromPortfolioHouses(houses: PortfolioHouse[]): PortfolioOwner[] {
  const map = new Map<string, PortfolioOwner>();
  for (const house of houses) {
    const email = (house.homeowner_email ?? "").trim().toLowerCase();
    const name = (house.homeowner_name ?? "").trim() || "Owner";
    const key = email || `name:${name.toLowerCase() || house.id}`;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        key,
        name,
        email: house.homeowner_email?.trim() ?? "",
        houseCount: 1,
        jobCount: house.job_count,
        overdueCount: house.overdueCount,
        dueSoonCount: house.dueSoonCount,
        scheduledCount: house.scheduledCount,
        houses: [house],
      });
      continue;
    }
    existing.houses.push(house);
    existing.houseCount += 1;
    existing.jobCount += house.job_count;
    existing.overdueCount += house.overdueCount;
    existing.dueSoonCount += house.dueSoonCount;
    existing.scheduledCount += house.scheduledCount;
    if (!existing.email && house.homeowner_email?.trim()) existing.email = house.homeowner_email.trim();
  }
  for (const owner of map.values()) {
    owner.houses.sort((a, b) => {
      const rank = maintenanceRank(a.status) - maintenanceRank(b.status);
      if (rank !== 0) return rank;
      return a.address_line.localeCompare(b.address_line);
    });
  }
  return [...map.values()].sort((a, b) => {
    const aRank = Math.min(...a.houses.map((h) => maintenanceRank(h.status)));
    const bRank = Math.min(...b.houses.map((h) => maintenanceRank(h.status)));
    if (aRank !== bRank) return aRank - bRank;
    return a.name.localeCompare(b.name);
  });
}

function asHomeownerProfile(row: HomeownerProfile): HomeownerProfile {
  return {
    ...row,
    display_name: row.display_name ?? null,
    phone: row.phone ?? null,
    email: row.email ?? null,
  };
}

async function ensureHomeownerProfile(sql: Sql, userId: string) {
  await sql`
    insert into homeowner_profiles (user_id, plan, status)
    values (${userId}, ${"basic"}, ${"active"})
    on conflict (user_id) do nothing
  `;
  const rows = await sql<HomeownerProfile>`
    select * from homeowner_profiles where user_id = ${userId} limit 1
  `;
  return asHomeownerProfile(rows[0]!);
}

export const getPortfolio = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { portfolio, role } = await requirePaidPortfolio(sql, context.userId);
    const houses = await sql<HomeownerHouse>`
      select p.*,
        c.name as company_name,
        (select count(*)::int from property_facts f where f.property_id = p.id) as fact_count,
        (select count(*)::int from property_photos ph where ph.property_id = p.id) as photo_count,
        (select count(*)::int from jobs j where j.property_id = p.id) as job_count,
        (select count(*)::int from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised')) as open_proposal_count,
        (select ph.src from property_photos ph where ph.property_id = p.id and ph.category not like 'line:%' order by case when ph.category = 'exterior' then 0 else 1 end, ph.created_at desc limit 1) as cover_src,
        (select j.title from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_title,
        (select j.completed_at from jobs j where j.property_id = p.id order by j.completed_at desc limit 1) as last_job_at,
        (select pr.title from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_title,
        (select pr.share_token from proposals pr where pr.property_id = p.id and pr.status in ('draft','sent','revised') order by pr.created_at desc limit 1) as open_token
      from portfolio_properties pp
      join properties p on p.id = pp.property_id
      join companies c on c.id = p.company_id
      where pp.portfolio_id = ${portfolio.id}
      order by p.address_line
    `;
    const seeded = await sql<{ property_id: string; c: number }>`
      select p.id as property_id, count(t.id)::int as c
      from portfolio_properties pp
      join properties p on p.id = pp.property_id
      left join maintenance_tasks t on t.property_id = p.id
      where pp.portfolio_id = ${portfolio.id}
      group by p.id
    `;
    for (const row of seeded) {
      await seedMaintenance(sql, row.property_id);
    }
    const allTasks = (
      await sql<
        MaintenanceTask & {
          address_line: string;
          city: string;
          state: string;
          zip: string;
          homeowner_name: string;
        }
      >`
        select t.*, p.address_line, p.city, p.state, p.zip, p.homeowner_name
        from maintenance_tasks t
        join portfolio_properties pp on pp.property_id = t.property_id
        join properties p on p.id = t.property_id
        where pp.portfolio_id = ${portfolio.id}
      `
    ).map((row) => ({ ...asMaintenanceTask(row), address_line: row.address_line, city: row.city, state: row.state, zip: row.zip, homeowner_name: row.homeowner_name }));
    const openTasks = allTasks.filter((task) => !task.completed_at);
    const today = todayIso();
    const tasksByHouse = new Map<string, typeof openTasks>();
    const completedByHouse = new Map<string, typeof allTasks>();
    for (const task of allTasks) {
      if (task.completed_at) {
        const list = completedByHouse.get(task.property_id) ?? [];
        list.push(task);
        completedByHouse.set(task.property_id, list);
      } else {
        const list = tasksByHouse.get(task.property_id) ?? [];
        list.push(task);
        tasksByHouse.set(task.property_id, list);
      }
    }
    const accepted = await acceptedEstimatesForPortfolio(sql, portfolio.id);
    const acceptedByHouse = new Map<string, PortfolioAcceptedEstimate[]>();
    for (const item of accepted) {
      const list = acceptedByHouse.get(item.property_id) ?? [];
      list.push(item);
      acceptedByHouse.set(item.property_id, list);
    }
    const listed: PortfolioHouse[] = houses.map((h) => {
      const tasks = tasksByHouse.get(h.id) ?? [];
      const acceptedEstimates = acceptedByHouse.get(h.id) ?? [];
      const nextMaint = nextOpenTask(tasks, today);
      const nextEstimate = acceptedEstimates[0];
      const estimateTask = nextEstimate
        ? {
            id: nextEstimate.id,
            title: nextEstimate.title,
            due_on: soldHoldDate(nextEstimate.accepted_at, nextEstimate.scheduled_on),
            scheduled_on: soldHoldDate(nextEstimate.accepted_at, nextEstimate.scheduled_on),
            status: "scheduled" as const,
            kind: "estimate" as const,
          }
        : null;
      const nextTask =
        nextMaint && (nextMaint.status === "overdue" || nextMaint.status === "dueSoon")
          ? { ...nextMaint, kind: "maintenance" as const }
          : estimateTask ?? (nextMaint ? { ...nextMaint, kind: "maintenance" as const } : null);
      const scheduledCount =
        tasks.filter((t) => taskStatus(t, today) === "scheduled").length + acceptedEstimates.length;
      const maintStatus = houseMaintenanceStatus(tasks, today);
      const status = acceptedEstimates.length && maintStatus === "current" ? "scheduled" : maintStatus;
      return {
        ...listRowFromCounts(h),
        company_name: h.company_name,
        open_title: h.open_title,
        open_token: h.open_token,
        homeowner_name: h.homeowner_name,
        status,
        overdueCount: tasks.filter((t) => taskStatus(t, today) === "overdue").length,
        dueSoonCount: tasks.filter((t) => taskStatus(t, today) === "dueSoon").length,
        scheduledCount,
        nextTask,
        acceptedEstimates,
        tasks,
        completedTasks: completedByHouse.get(h.id) ?? [],
      };
    });
    listed.sort((a, b) => {
      const rank = maintenanceRank(a.status) - maintenanceRank(b.status);
      if (rank !== 0) return rank;
      return a.address_line.localeCompare(b.address_line);
    });
    const upcoming: PortfolioUpcoming[] = [
      ...openTasks
        .filter((t) => isUpcomingTask(t, today))
        .map((t) => ({
          id: t.id,
          property_id: t.property_id,
          title: t.title,
          system_name: t.system_name,
          due_on: t.due_on,
          scheduled_on: t.scheduled_on,
          scheduled_note: t.scheduled_note,
          status: taskStatus(t, today),
          address_line: t.address_line,
          city: t.city,
          state: t.state,
          zip: t.zip,
          homeowner_name: t.homeowner_name,
          kind: "maintenance" as const,
          share_token: null,
        })),
      ...accepted.map((item) => ({
        id: item.id,
        property_id: item.property_id,
        title: item.title,
        system_name: item.company_name,
        due_on: soldHoldDate(item.accepted_at, item.scheduled_on),
        scheduled_on: soldHoldDate(item.accepted_at, item.scheduled_on),
        scheduled_note:
          item.scheduled_note ||
          `Agreed estimate from ${item.company_name}. Hold is Sunday of the sold week and can move for weather.`,
        status: "scheduled" as const,
        address_line: item.address_line,
        city: item.city,
        state: item.state,
        zip: item.zip,
        homeowner_name: item.homeowner_name,
        kind: "estimate" as const,
        share_token: item.share_token,
      })),
    ].sort((a, b) => {
      const rank = maintenanceRank(a.status) - maintenanceRank(b.status);
      if (rank !== 0) return rank;
      return relevantTaskDate(a).localeCompare(relevantTaskDate(b));
    });
    const owners = ownersFromPortfolioHouses(listed);
    const cap = num(portfolio.included_count) || MANAGE_INCLUDED;
    const extra = num(portfolio.extra_slots);
    const extraSeats = num(portfolio.extra_seats);
    return {
      id: portfolio.id,
      name: portfolio.name,
      phone: portfolio.phone,
      email: portfolio.email,
      logo_src: portfolio.logo_src,
      included: cap,
      extra,
      extraSeats,
      seatCap: 1 + extraSeats,
      role,
      cap: cap + extra,
      houseCount: listed.length,
      houses: listed,
      owners,
      upcoming,
      counts: {
        overdue: listed.filter((h) => h.status === "overdue").length,
        dueSoon: listed.filter((h) => h.status === "dueSoon").length,
        scheduled: listed.filter((h) => h.status === "scheduled").length,
        current: listed.filter((h) => h.status === "current").length,
      },
    };
  });

export const addPortfolioProperty = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      addressLine: string;
      city: string;
      state: string;
      zip: string;
      ownerName?: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const address = data.addressLine.trim();
    if (address.length < 3) throw new Error("Need the street address.");
    const count = await sql<{ c: number }>`
      select count(*)::int as c from portfolio_properties where portfolio_id = ${portfolio.id}
    `;
    const cap = (num(portfolio.included_count) || MANAGE_INCLUDED) + num(portfolio.extra_slots);
    if (num(count[0]?.c) >= cap) {
      return { ok: false as const, needExtra: true as const };
    }
    const existing = (
      await sql<Property>`
        select p.*
        from portfolio_properties pp
        join properties p on p.id = pp.property_id
        where pp.portfolio_id = ${portfolio.id}
          and lower(trim(p.address_line)) = ${address.toLowerCase()}
        limit 1
      `
    )[0];
    if (existing) return { ok: true as const, propertyId: existing.id, needExtra: false as const };
    assertAddressAvailable(
      await findClaimedByOther(sql, {
        addressLine: address,
        zip: data.zip,
      }),
    );
    const id = crypto.randomUUID();
    const owner = data.ownerName?.trim() || "Owner";
    await sql`
      insert into properties (
        id, company_id, share_token, invite_token, invite_status,
        address_line, city, state, zip, homeowner_name, homeowner_email
      ) values (
        ${id}, ${HOUSEHOLD_COMPANY}, ${slugToken()}, ${slugToken()}, ${"pending"},
        ${address}, ${data.city.trim() || "—"}, ${data.state.trim() || "GA"}, ${data.zip.trim() || "—"},
        ${owner}, ${""}
      )
    `;
    await sql`
      insert into portfolio_properties (portfolio_id, property_id)
      values (${portfolio.id}, ${id})
    `;
    await seedMaintenance(sql, id);
    return { ok: true as const, propertyId: id, needExtra: false as const };
  });

export const getPortfolioRecord = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((id: string) => id)
  .handler(async ({ context, data: id }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const rows = await sql<Property>`
      select p.*
      from properties p
      join portfolio_properties pp on pp.property_id = p.id
      where p.id = ${id} and pp.portfolio_id = ${portfolio.id}
      limit 1
    `;
    if (!rows[0]) throw new Error("Property not found");
    await seedMaintenance(sql, id);
    const house = await loadHouse(sql, rows[0]);
    const tasks = (await sql<MaintenanceTask>`
      select * from maintenance_tasks where property_id = ${id}
      order by completed_at nulls first, due_on
    `).map(asMaintenanceTask);
    const acceptedEstimates = await acceptedEstimatesForPortfolio(sql, portfolio.id, id);
    const workInvites = await workInvitesForProperty(sql, id);
    const shopEstimates = await shopEstimatesAtAddress(sql, rows[0]);
    const knownProviders = await knownProvidersForProperty(sql, rows[0]);
    return {
      house,
      tasks,
      acceptedEstimates,
      workInvites,
      shopEstimates,
      knownProviders,
      portfolioName: portfolio.name,
      claimed: Boolean(rows[0].homeowner_user_id),
    };
  });

export const completePortfolioMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { taskId: string; notes?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const task = (
      await sql<MaintenanceTask>`
        select t.*
        from maintenance_tasks t
        join portfolio_properties pp on pp.property_id = t.property_id
        where t.id = ${data.taskId} and pp.portfolio_id = ${portfolio.id}
        limit 1
      `
    )[0];
    if (!task) throw new Error("Task not found");
    await sql`
      update maintenance_tasks
      set completed_at = now(),
          notes = ${data.notes?.trim() || task.notes},
          scheduled_on = null,
          scheduled_note = null
      where id = ${task.id}
    `;
    const nextCadence = scheduleCadence(task.cadence);
    await sql`
      insert into maintenance_tasks (id, property_id, title, system_name, cadence, due_on, notes, alert_on)
      values (
        ${crypto.randomUUID()}, ${task.property_id}, ${task.title}, ${task.system_name}, ${nextCadence},
        ${nextDue(nextCadence)}, ${task.notes}, ${task.alert_on !== false}
      )
    `;
    return { ok: true as const };
  });

export const schedulePortfolioMaintenance = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { taskId: string; scheduledOn: string | null; scheduledNote?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const task = (
      await sql<MaintenanceTask>`
        select t.*
        from maintenance_tasks t
        join portfolio_properties pp on pp.property_id = t.property_id
        where t.id = ${data.taskId} and pp.portfolio_id = ${portfolio.id} and t.completed_at is null
        limit 1
      `
    )[0];
    if (!task) throw new Error("Task not found");
    const scheduledOn = data.scheduledOn == null || data.scheduledOn.trim() === ""
      ? null
      : parseIsoDate(data.scheduledOn);
    if (data.scheduledOn && data.scheduledOn.trim() && !scheduledOn) {
      throw new Error("Need a real date.");
    }
    const note = data.scheduledNote?.trim() || null;
    await sql`
      update maintenance_tasks
      set scheduled_on = ${scheduledOn},
          scheduled_note = ${scheduledOn ? note : null}
      where id = ${task.id}
    `;
    return { ok: true as const };
  });

export const updatePortfolio = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      name: string;
      phone: string;
      email: string;
      logo_src?: string | null;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio, role } = await requirePaidPortfolio(sql, context.userId);
    if (role !== "owner") throw new Error("Only the office owner can change office settings.");
    const name = data.name.trim() || portfolio.name;
    await sql`
      update portfolios
      set name = ${name},
          phone = ${data.phone.trim() || null},
          email = ${data.email.trim() || portfolio.email},
          logo_src = ${data.logo_src === undefined ? portfolio.logo_src : data.logo_src}
      where id = ${portfolio.id}
    `;
    const rows = await sql<Portfolio>`select * from portfolios where id = ${portfolio.id}`;
    return asPortfolio(rows[0]!);
  });

export const updateHomeownerProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { displayName: string; phone: string; email: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const profile = await ensureHomeownerProfile(sql, context.userId);
    const display = data.displayName.trim() || profile.display_name;
    await sql`
      update homeowner_profiles
      set display_name = ${display},
          phone = ${data.phone.trim() || null},
          email = ${data.email.trim() || profile.email}
      where user_id = ${context.userId}
    `;
    const rows = await sql<HomeownerProfile>`
      select * from homeowner_profiles where user_id = ${context.userId} limit 1
    `;
    return asHomeownerProfile(rows[0]!);
  });

export const invitePortfolioOwner = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; email: string; name?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio } = await requirePaidPortfolio(sql, context.userId);
    const property = (
      await sql<Property>`
        select p.*
        from properties p
        join portfolio_properties pp on pp.property_id = p.id
        where p.id = ${data.propertyId} and pp.portfolio_id = ${portfolio.id}
        limit 1
      `
    )[0];
    if (!property) throw new Error("Property not found");
    const email = data.email.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Need the owner's email.");
    if (property.homeowner_user_id) {
      const same = property.homeowner_email.trim().toLowerCase() === email;
      if (!same) {
        throw new Error("This house already has an owner. They transfer the record from their login.");
      }
    }
    const name = data.name?.trim() || property.homeowner_name || "Owner";
    await sql`
      update properties
      set homeowner_email = ${email},
          homeowner_name = ${name},
          invite_status = ${property.homeowner_user_id ? "claimed" : "sent"}
      where id = ${property.id}
    `;
    const origin = (process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(/\/+$/, "");
    const inviteUrl = `${origin}/invite/${property.invite_token}`;
    const address = `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
    let emailed = false;
    try {
      const { deliverManagerInviteEmail } = await import("./mail");
      await deliverManagerInviteEmail({
        to: email,
        name,
        office: portfolio.name,
        address,
        inviteUrl,
      });
      emailed = true;
    } catch (err) {
      console.error("[mail] manager invite failed", err);
    }
    return {
      inviteToken: property.invite_token,
      emailed,
      claimed: Boolean(property.homeowner_user_id),
    };
  });

export const inviteNamedShop = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: {
      propertyId: string;
      shopEmail: string;
      shopName?: string;
      title: string;
      body: string;
    }) => input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = await canWriteFile(sql, context.userId, data.propertyId);
    if (!property) throw new Error("Property not found");
    const email = data.shopEmail.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Need the shop email.");
    const title = data.title.trim();
    const body = data.body.trim();
    if (title.length < 4) throw new Error("Name the job in a sentence.");
    if (body.length < 8) throw new Error("Tell the shop what you need.");
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const fromName =
      session?.email?.split("@")[0] || property.homeowner_name || "The Property Record";
    const id = crypto.randomUUID();
    const token = slugToken();
    const shopName = data.shopName?.trim() || null;
    await sql`
      insert into file_work_invites (
        id, property_id, invited_by_user_id, shop_email, shop_name, title, body, share_token, status
      ) values (
        ${id}, ${property.id}, ${context.userId}, ${email}, ${shopName}, ${title}, ${body}, ${token}, ${"open"}
      )
    `;
    const origin = (process.env.BETTER_AUTH_URL?.trim() || "https://planitservice.com").replace(
      /\/+$/,
      "",
    );
    const quoteUrl = `${origin}/app/new?invite=${token}`;
    const houseUrl = `${origin}/house/${property.share_token}`;
    const address = `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`;
    let emailed = false;
    try {
      const { deliverNamedShopInviteEmail } = await import("./mail");
      await deliverNamedShopInviteEmail({
        to: email,
        shopName: shopName || undefined,
        fromName,
        address,
        title,
        body,
        quoteUrl,
        houseUrl,
      });
      emailed = true;
    } catch (err) {
      console.error("[mail] named shop invite failed", err);
    }
    return { id, token, emailed, quoteUrl };
  });

export const getNamedWorkInvite = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((token: string) => token)
  .handler(async ({ context, data: token }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const invite = (
      await sql<FileWorkInvite>`
        select * from file_work_invites where share_token = ${token} limit 1
      `
    )[0];
    if (!invite) throw new Error("Invite not found");
    const { company } = await requirePaidShop(sql, context.userId, session?.email);
    const mailbox = await shopMailbox(sql, company, session?.email);
    if (!shopCanOpenInvite(invite.shop_email, mailbox)) {
      throw new Error("This invite was sent to a different shop email.");
    }
    const property = (
      await sql<Property>`select * from properties where id = ${invite.property_id} limit 1`
    )[0];
    if (!property) throw new Error("Property not found");
    const photos = await sql<PropertyPhoto>`
      select * from property_photos where property_id = ${property.id} order by created_at desc
    `;
    return {
      invite,
      property,
      photos,
      address: `${property.address_line}, ${property.city}, ${property.state} ${property.zip}`,
    };
  });

export const listOfficeTeam = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const { portfolio, role } = await requirePaidPortfolio(sql, context.userId);
    const members = await sql<PortfolioMember>`
      select * from portfolio_members where portfolio_id = ${portfolio.id} order by role, email
    `;
    return {
      role,
      extraSeats: num(portfolio.extra_seats),
      seatCap: 1 + num(portfolio.extra_seats),
      members,
    };
  });

export const addOfficeMember = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { email: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { portfolio, role } = await requirePaidPortfolio(sql, context.userId);
    if (role !== "owner") throw new Error("Only the office owner can add seats.");
    const email = data.email.trim().toLowerCase();
    if (!email.includes("@")) throw new Error("Need a real email");
    const existing = await sql<{ email: string }>`
      select email from portfolio_members where portfolio_id = ${portfolio.id} and lower(email) = ${email} limit 1
    `;
    if (existing[0]) return { ok: true as const, already: true as const, needSeat: false as const };
    const count = await sql<{ c: number }>`
      select count(*)::int as c from portfolio_members where portfolio_id = ${portfolio.id}
    `;
    const cap = 1 + num(portfolio.extra_seats);
    if (num(count[0]?.c) >= cap) {
      return { ok: false as const, already: false as const, needSeat: true as const };
    }
    const userId = await userIdForEmail(sql, email);
    await sql`
      insert into portfolio_members (id, portfolio_id, user_id, email, role)
      values (${crypto.randomUUID()}, ${portfolio.id}, ${userId}, ${email}, ${"staff"})
      on conflict (portfolio_id, email) do update set user_id = coalesce(excluded.user_id, portfolio_members.user_id)
    `;
    return { ok: true as const, already: false as const, needSeat: false as const };
  });

type WarrantyWrite = {
  id?: string;
  propertyId: string;
  tradeId: string;
  jobId?: string | null;
  proposalId?: string | null;
  productName?: string;
  manufacturer?: string;
  serialNumber?: string;
  modelNumber?: string;
  color?: string;
  sku?: string;
  purchasedOn?: string;
  installedOn?: string;
  warrantyYears?: number | null;
  warrantyExpires?: string;
  coverage?: string;
  installerName?: string;
  registered?: boolean;
  registerUrl?: string;
  claimPhone?: string;
  notes?: string;
  barcodeSrc?: string | null;
  cardSrc?: string | null;
};

function blankToNull(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

function assertWarrantyPhoto(src: string | null | undefined, label: string) {
  if (!src) return null;
  if (src.startsWith("data:image/") || src.startsWith("/")) return src;
  throw new Error(`${label} photo is not a valid image`);
}

async function writeWarranty(sql: Sql, propertyId: string, createdBy: "contractor" | "homeowner", data: WarrantyWrite) {
  if (!data.tradeId.trim()) throw new Error("Pick a trade for this warranty");
  const years = data.warrantyYears == null || Number.isNaN(Number(data.warrantyYears)) ? null : num(data.warrantyYears);
  const expires =
    blankToNull(data.warrantyExpires) || warrantyExpiry(blankToNull(data.installedOn), years);
  const barcode = assertWarrantyPhoto(data.barcodeSrc, "Barcode");
  const card = assertWarrantyPhoto(data.cardSrc, "Warranty card");
  const id = data.id?.trim() || crypto.randomUUID();
  const existing = data.id
    ? (
        await sql<WarrantyRecord>`
          select * from property_warranties
          where id = ${id} and property_id = ${propertyId} limit 1
        `
      )[0]
    : undefined;
  if (data.id && !existing) throw new Error("Warranty not found");
  await sql`
    insert into property_warranties (
      id, property_id, trade_id, job_id, proposal_id,
      product_name, manufacturer, serial_number, model_number, color, sku,
      purchased_on, installed_on, warranty_years, warranty_expires, coverage,
      installer_name, registered, register_url, claim_phone, notes,
      barcode_src, card_src, created_by, updated_at
    )
    values (
      ${id}, ${propertyId}, ${data.tradeId.trim()},
      ${blankToNull(data.jobId)}, ${blankToNull(data.proposalId)},
      ${blankToNull(data.productName)}, ${blankToNull(data.manufacturer)},
      ${blankToNull(data.serialNumber)}, ${blankToNull(data.modelNumber)},
      ${blankToNull(data.color)}, ${blankToNull(data.sku)},
      ${blankToNull(data.purchasedOn)}, ${blankToNull(data.installedOn)},
      ${years}, ${expires}, ${blankToNull(data.coverage)},
      ${blankToNull(data.installerName)}, ${Boolean(data.registered)},
      ${blankToNull(data.registerUrl)}, ${blankToNull(data.claimPhone)},
      ${blankToNull(data.notes)},
      ${barcode ?? existing?.barcode_src ?? null},
      ${card ?? existing?.card_src ?? null},
      ${existing?.created_by ?? createdBy},
      now()
    )
    on conflict (id) do update set
      trade_id = excluded.trade_id,
      job_id = excluded.job_id,
      proposal_id = excluded.proposal_id,
      product_name = excluded.product_name,
      manufacturer = excluded.manufacturer,
      serial_number = excluded.serial_number,
      model_number = excluded.model_number,
      color = excluded.color,
      sku = excluded.sku,
      purchased_on = excluded.purchased_on,
      installed_on = excluded.installed_on,
      warranty_years = excluded.warranty_years,
      warranty_expires = excluded.warranty_expires,
      coverage = excluded.coverage,
      installer_name = excluded.installer_name,
      registered = excluded.registered,
      register_url = excluded.register_url,
      claim_phone = excluded.claim_phone,
      notes = excluded.notes,
      barcode_src = coalesce(excluded.barcode_src, property_warranties.barcode_src),
      card_src = coalesce(excluded.card_src, property_warranties.card_src),
      updated_at = now()
  `;
  const saved = (
    await sql<WarrantyRecord>`select * from property_warranties where id = ${id} limit 1`
  )[0];
  if (!saved) throw new Error("Could not save the warranty");
  return asWarranty(saved);
}

async function invoiceForPropertyProposal(
  sql: Sql,
  property: Property,
  proposalId: string,
): Promise<import("./invoice").InvoiceView> {
  const proposal = (
    await sql<Proposal>`
      select * from proposals
      where id = ${proposalId} and property_id = ${property.id} limit 1
    `
  )[0];
  if (!proposal) throw new Error("Invoice not found for this house");
  const items = await sql<ProposalItem>`
    select * from proposal_items where proposal_id = ${proposal.id} order by sort_order
  `;
  const companyRows = await sql<Company>`select * from companies where id = ${proposal.company_id}`;
  const company = companyRows[0];
  if (!company) throw new Error("Shop not found");
  const hydrated = items.map((i) =>
    hydrateItem({ ...i, included: Boolean(i.included), optional: Boolean(i.optional) }),
  );
  return {
    proposal: {
      id: proposal.id,
      sent_at: proposal.sent_at,
      accepted_at: proposal.accepted_at,
      created_at: proposal.created_at,
      payment_link: proposal.payment_link,
    },
    items: hydrated,
    property,
    company: publicCompany(asCompany(company)),
    salesRep: await salesRepForProposal(sql, proposal),
    salesReps: await salesRepsForProposal(sql, proposal),
  };
}

export const getTradeInvoice = createServerFn({ method: "POST" })
  .middleware([optionalAuthMiddleware])
  .validator((input: { propertyId: string; proposalId: string; token?: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const property = (
      await sql<Property>`select * from properties where id = ${data.propertyId} limit 1`
    )[0];
    if (!property) throw new Error("Property not found");
    const token = data.token?.trim() ?? "";
    const tokenOk = Boolean(token) && (property.share_token === token || property.invite_token === token);
    if (!tokenOk) {
      const userId = context.userId;
      if (!userId) throw new Error("Sign in to open this invoice");
      let allowed = property.homeowner_user_id === userId;
      if (!allowed) {
        try {
          const { company } = await shopFor(sql, userId, context.email);
          allowed = property.company_id === company.id;
        } catch {
          allowed = false;
        }
      }
      if (!allowed) {
        const member = await sql<{ id: string }>`
          select pm.id from portfolio_members pm
          join portfolios po on po.id = pm.portfolio_id
          join portfolio_properties pp on pp.portfolio_id = po.id
          where pm.user_id = ${userId} and pp.property_id = ${property.id}
          limit 1
        `;
        allowed = Boolean(member[0]);
      }
      if (!allowed) throw new Error("Property not found");
    }
    return invoiceForPropertyProposal(sql, property, data.proposalId);
  });

export const saveWarrantyContractor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: WarrantyWrite) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    await requireOwnedProperty(sql, company.id, data.propertyId);
    return writeWarranty(sql, data.propertyId, "contractor", data);
  });

export const saveWarrantyPublic = createServerFn({ method: "POST" })
  .validator((input: WarrantyWrite & { token: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${data.token} or invite_token = ${data.token} limit 1
    `;
    if (!rows[0] || rows[0].id !== data.propertyId) throw new Error("Property Record not found");
    return writeWarranty(sql, rows[0].id, "homeowner", data);
  });

export const saveWarrantyHome = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: WarrantyWrite) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where id = ${data.propertyId} and homeowner_user_id = ${context.userId} limit 1
    `;
    if (!rows[0]) throw new Error("Property not found");
    return writeWarranty(sql, rows[0].id, "homeowner", data);
  });

export const deleteWarrantyContractor = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; warrantyId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const company = await companyFor(sql, context.userId, session?.email);
    await requireOwnedProperty(sql, company.id, data.propertyId);
    await sql`
      delete from property_warranties
      where id = ${data.warrantyId} and property_id = ${data.propertyId}
    `;
    return { ok: true as const };
  });

export const deleteWarrantyPublic = createServerFn({ method: "POST" })
  .validator((input: { token: string; warrantyId: string }) => input)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where share_token = ${data.token} or invite_token = ${data.token} limit 1
    `;
    if (!rows[0]) throw new Error("Property Record not found");
    await sql`
      delete from property_warranties
      where id = ${data.warrantyId} and property_id = ${rows[0].id}
    `;
    return { ok: true as const };
  });

export const deleteWarrantyHome = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { propertyId: string; warrantyId: string }) => input)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const rows = await sql<Property>`
      select * from properties where id = ${data.propertyId} and homeowner_user_id = ${context.userId} limit 1
    `;
    if (!rows[0]) throw new Error("Property not found");
    await sql`
      delete from property_warranties
      where id = ${data.warrantyId} and property_id = ${rows[0].id}
    `;
    return { ok: true as const };
  });



// ---------------------------------------------------------------------------
// Work orders (Sprint 1 #4). Shop-only; every call is scoped to the caller's
// company_id. PM/homeowner read status only through loadHouse/loadProposal.

async function shopForWorkOrders(userId: string) {
  const sql = await getSql();
  const { getSessionUser } = await import("@/lib/auth/verify.server");
  const session = await getSessionUser();
  const { company } = await requirePaidShop(sql, userId, session?.email);
  return { sql, company, actor: session?.email || company.name };
}

export const getWorkOrderForProposal = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: string | { proposalId: string; workOrderId?: string | null }) =>
    typeof input === "string" ? { proposalId: input, workOrderId: null } : input,
  )
  .handler(
    async ({
      context,
      data: { proposalId, workOrderId },
    }): Promise<(WorkOrderBundle & JobNimbusPanelInfo & { series: VisitSeries; customerNotes: CustomerNote[] }) | null> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    const owned = await sql<{ id: string }>`
      select id from proposals where id = ${proposalId} and company_id = ${company.id} limit 1
    `;
    if (!owned[0]) throw new Error("Proposal not found");
    const bundle = await loadWorkOrderForProposal(sql, company.id, proposalId, workOrderId);
    if (!bundle) return null;
    // jobNimbusEnabled is false (and nothing JobNimbus is returned) for every
    // company other than Gutters Plus / Painting Plus.
    const jobNimbus = await jobNimbusPanelInfo(sql, company.id, bundle.workOrder, bundle.items);
    const series = await loadVisitSeries(sql, company.id, proposalId);
    // Customer notes (line change requests and customer messages) with the
    // shop's answers and confirmations, shown on the work order.
    const customerNotes = await loadCustomerNotes(sql, proposalId);
    return { ...bundle, ...jobNimbus, series, customerNotes };
  });

/** Series info for a sold proposal, even before its first work order exists. */
export const getVisitSeries = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((proposalId: string) => proposalId)
  .handler(async ({ context, data: proposalId }): Promise<VisitSeries> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    return loadVisitSeries(sql, company.id, proposalId);
  });

/** Shop sets the contract's number of visits (the "of 3"). */
export const setVisitCount = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string; visitCount: number | null }) => input)
  .handler(async ({ context, data }): Promise<VisitSeries> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    await setProposalVisitCount(sql, company.id, data.proposalId, data.visitCount);
    return loadVisitSeries(sql, company.id, data.proposalId);
  });

/** "Create next visit work order": a new WO for the next visit, never automatic. */
export const createNextVisit = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string }) => input)
  .handler(async ({ context, data }): Promise<{ workOrderId: string; visitIndex: number }> => {
    const { company, actor } = await shopForWorkOrders(context.userId);
    const wo = await withTransaction((tx) => createNextVisitWorkOrder(tx, company.id, data.proposalId, actor));
    return { workOrderId: wo.id, visitIndex: wo.visit_index ?? 1 };
  });

/** Assignment email via the shop's normal sender (mail.ts). Plain info, no link. */
const sendAssignmentEmail: AssignmentNotifier = async (email) => {
  const { deliverWorkOrderAssignmentEmail } = await import("./mail");
  await deliverWorkOrderAssignmentEmail(email);
};

/**
 * "Create work order" (manual only, AC 4.1): idempotent, never makes a second
 * WO for a proposal. Optional assignee/dates apply only when this call created
 * the WO; a duplicate click returns the existing WO untouched.
 */
export const createWorkOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string; patch?: Pick<WorkOrderPatch, "assigneeEmail" | "startDate" | "startTime" | "endDate" | "endTime"> }) => {
    // Fail before anything is created.
    if (input.patch?.assigneeEmail) normalizeAssigneeEmail(input.patch.assigneeEmail);
    const { startDate, endDate } = input.patch ?? {};
    if (startDate && endDate && endDate < startDate) throw new Error("End date is before the start date.");
    return input;
  })
  .handler(async ({ context, data }): Promise<WorkOrderBundle> => {
    const { sql, company, actor } = await shopForWorkOrders(context.userId);
    const made = await withTransaction(async (tx) => {
      const owned = await tx<{ id: string }>`
        select id from proposals where id = ${data.proposalId} and company_id = ${company.id} limit 1
      `;
      if (!owned[0]) throw new Error("Proposal not found");
      const ensured = await ensureWorkOrder(tx, data.proposalId, actor);
      if (!ensured) throw new Error("Open a work order after the estimate is accepted.");
      return ensured;
    });
    const p = data.patch;
    if (made.created && p && (p.assigneeEmail || p.startDate || p.endDate)) {
      await updateWorkOrderFields(sql, company.id, made.workOrder.id, p, actor, { notify: sendAssignmentEmail });
    }
    const bundle = await loadWorkOrderForProposal(sql, company.id, data.proposalId);
    if (!bundle) throw new Error("Work order not found");
    return bundle;
  });

/** Saved workers for the assignee dropdown. Empty + ready:false until migration 0064 runs. */
export const listWorkers = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }): Promise<ShopWorkersResult> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    return listShopWorkers(sql, company.id);
  });

/** "+ Add worker": saves name + email to the shop's worker list and returns it. */
export const addWorker = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { name: string; email: string; employmentType?: string | null }) => input)
  .handler(async ({ context, data }): Promise<ShopWorker> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    return addShopWorker(sql, company.id, data);
  });

/** Mark a saved worker 1099 contractor or W2 employee (null clears it). */
export const setWorkerEmploymentType = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workerId: string; employmentType: string | null }) => {
    if (!input?.workerId) throw new Error("Worker not found");
    return input;
  })
  .handler(async ({ context, data }): Promise<ShopWorker> => {
    const { sql, company } = await shopForWorkOrders(context.userId);
    return setShopWorkerEmploymentType(sql, company.id, data.workerId, data.employmentType);
  });

/**
 * "Reopen work order" on a completed WO: same WO goes back to In progress and
 * becomes editable again; the proposal returns to accepted. Logged in Activity.
 */
export const reopenWorkOrderFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string }) => {
    if (!input?.workOrderId) throw new Error("Work order not found");
    return input;
  })
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForWorkOrders(context.userId);
    const wo = await withTransaction((tx) => reopenWorkOrder(tx, company.id, data.workOrderId, actor));
    return { ok: true as const, status: wo.status };
  });

export const updateWorkOrderStatus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string; status: string }) => input)
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForWorkOrders(context.userId);
    const wo = await withTransaction((tx) =>
      setWorkOrderStatus(tx, company.id, data.workOrderId, data.status, actor),
    );
    return { ok: true as const, status: wo.status };
  });

export const updateWorkOrderActualTime = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string; patch: Pick<WorkOrderPatch, "startDate" | "startTime" | "endDate" | "endTime"> }) => {
    if (!input?.workOrderId) throw new Error("Work order not found");
    return input;
  })
  .handler(async ({ context, data }) => {
    const { sql, company, actor } = await shopForWorkOrders(context.userId);
    // Schedule only. Does not email the worker and does not change status.
    await updateWorkOrderActualTimes(sql, company.id, data.workOrderId, data.patch ?? {}, actor);
    return { ok: true as const };
  });

export const updateWorkOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string; patch: WorkOrderPatch }) => input)
  .handler(async ({ context, data }) => {
    const { sql, company, actor } = await shopForWorkOrders(context.userId);
    // Not in a transaction: the assignment email is sent after the row saves,
    // and a mail failure is logged without undoing the save (AC 4.3a).
    await updateWorkOrderFields(sql, company.id, data.workOrderId, data.patch, actor, {
      notify: sendAssignmentEmail,
    });
    return { ok: true as const };
  });

/**
 * "Send to JobNimbus" (Gutters Plus / Painting Plus only). Idempotent: a work
 * order already linked to JobNimbus returns the existing link. The API key is
 * read server-side only. Runs in a transaction so the row lock serializes
 * double clicks.
 */
export const sendWorkOrderToJobNimbus = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string; type?: string | null }) => {
    if (!input?.workOrderId) throw new Error("Work order not found");
    if (input.type != null && input.type !== "" && !isJobNimbusWorkOrderType(input.type)) {
      throw new Error("Pick a valid JobNimbus work order type.");
    }
    return input;
  })
  .handler(async ({ context, data }): Promise<JobNimbusSyncResult> => {
    const { company, actor } = await shopForWorkOrders(context.userId);
    const type = data.type ? (data.type as JobNimbusWorkOrderType) : null;
    return withTransaction((tx) => syncWorkOrderToJobNimbus(tx, company.id, data.workOrderId, actor, { type }));
  });

// ---------------------------------------------------------------------------
// Invoices (Sprint 1 #5). Shop writes are scoped to the caller's company_id.
// Homeowners and entitled PMs read through listPropertyInvoices / getInvoiceView.
// No payment processing; "Mark paid" is a manual, append-only record.

async function shopForInvoices(userId: string) {
  const { sql, company, actor } = await shopForWorkOrders(userId);
  return { sql, company, actor: { userId, label: actor } as InvoiceActor };
}

export const getInvoiceForWorkOrder = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((workOrderId: string) => workOrderId)
  .handler(async ({ context, data: workOrderId }): Promise<InvoiceBundle | null> => {
    const { sql, company } = await shopForInvoices(context.userId);
    return loadInvoiceForWorkOrder(sql, company.id, workOrderId);
  });

export const createInvoiceFromWorkOrder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { workOrderId: string; dueDate?: string | null }) => input)
  .handler(async ({ context, data }): Promise<InvoiceBundle> => {
    const { sql, company, actor } = await shopForInvoices(context.userId);
    await withTransaction((tx) =>
      ensureInvoiceForWorkOrder(tx, company.id, data.workOrderId, actor, { dueDate: data.dueDate ?? null }),
    );
    const bundle = await loadInvoiceForWorkOrder(sql, company.id, data.workOrderId);
    if (!bundle) throw new Error("Invoice not found");
    return bundle;
  });

export const updateInvoiceDraftFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { invoiceId: string; patch: InvoicePatch }) => input)
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForInvoices(context.userId);
    await withTransaction((tx) => updateDraftInvoice(tx, company.id, data.invoiceId, data.patch, actor));
    return { ok: true as const };
  });

/**
 * Draft → Sent, then email the homeowner (if the record has an email) from the
 * shop's normal sender. A mail failure does not undo the status change.
 */
export const sendInvoiceFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((invoiceId: string) => invoiceId)
  .handler(async ({ context, data: invoiceId }) => {
    const { sql, company, actor } = await shopForInvoices(context.userId);
    const inv = await withTransaction((tx) => markInvoiceSent(tx, company.id, invoiceId, actor));
    const bundle = await loadInvoice(sql, { kind: "shop", companyId: company.id }, inv.id);
    const ctx = (
      await sql<{
        homeowner_email: string | null;
        address_line: string | null;
        invite_token: string | null;
        proposal_link: string | null;
        shop_link: string | null;
        shop_email: string | null;
      }>`
        select p.homeowner_email, p.address_line, p.invite_token,
          pr.payment_link as proposal_link, c.payment_link as shop_link, c.email as shop_email
        from invoices i
        join properties p on p.id = i.property_id
        join proposals pr on pr.id = i.proposal_id and pr.company_id = i.company_id
        join companies c on c.id = i.company_id
        where i.id = ${inv.id} and i.company_id = ${company.id}
        limit 1
      `
    )[0];
    let emailed = false;
    if (ctx?.homeowner_email) {
      // Same single button as the invoice view (6.1 ruling / 6.2 resolution).
      const payUrl = bundle.payButton?.href ?? null;
      try {
        const { deliverInvoiceEmail } = await import("./mail");
        await deliverInvoiceEmail({
          to: ctx.homeowner_email,
          shopName: company.name,
          shopReplyTo: ctx.shop_email,
          invoiceId: inv.id,
          subject: `Invoice ${invoiceSeqLabel(inv.seq)} from ${company.name}`,
          text: renderInvoiceText({
            shopName: company.name,
            seq: inv.seq,
            number: inv.number,
            dueDate: inv.due_date,
            amountDue: bundle.totals.amountDue,
            payUrl,
            propertyAddress: ctx.address_line ?? "",
          }),
        });
        emailed = true;
      } catch (error) {
        await addInvoiceNote(sql, company.id, inv.id, actor, `Invoice email failed: ${error instanceof Error ? error.message : "unknown error"}`);
      }
    }
    return { ok: true as const, emailed };
  });

export const markInvoicePaidFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { invoiceId: string; amount?: number | null; method?: string | null; note?: string | null; paidOn?: string | null }) => input)
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForInvoices(context.userId);
    const { invoice } = await withTransaction((tx) => markInvoicePaid(tx, company.id, data.invoiceId, actor, data));
    return { ok: true as const, status: invoice.status };
  });

export const retractInvoicePaymentFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { paymentId: string; note?: string | null }) => input)
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForInvoices(context.userId);
    const invoice = await withTransaction((tx) => retractInvoicePayment(tx, company.id, data.paymentId, actor, data.note));
    return { ok: true as const, status: invoice.status };
  });

export const voidInvoiceFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { invoiceId: string; note?: string | null }) => input)
  .handler(async ({ context, data }) => {
    const { company, actor } = await shopForInvoices(context.userId);
    await withTransaction((tx) => voidInvoice(tx, company.id, data.invoiceId, actor, data.note));
    return { ok: true as const };
  });

export const addInvoiceNoteFn = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { invoiceId: string; note: string }) => input)
  .handler(async ({ context, data }) => {
    const { sql, company, actor } = await shopForInvoices(context.userId);
    await addInvoiceNote(sql, company.id, data.invoiceId, actor, data.note);
    return { ok: true as const };
  });

/**
 * Read-only invoice list for the homeowner (/home) or an entitled PM
 * (portfolio file). Anyone else gets an empty list.
 */
export const listPropertyInvoices = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((propertyId: string) => propertyId)
  .handler(async ({ context, data: propertyId }): Promise<InvoiceSummary[]> => {
    const sql = await getSql();
    const asOwner = await listInvoicesForProperty(sql, { kind: "homeowner", userId: context.userId }, propertyId);
    if (asOwner.length) return asOwner;
    return listInvoicesForProperty(sql, { kind: "pm", userId: context.userId }, propertyId);
  });

/** One invoice, read-only, for the homeowner or an entitled PM. */
export const getInvoiceView = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((invoiceId: string) => invoiceId)
  .handler(async ({ context, data: invoiceId }): Promise<InvoiceBundle> => {
    const sql = await getSql();
    try {
      return await loadInvoice(sql, { kind: "homeowner", userId: context.userId }, invoiceId);
    } catch {
      return loadInvoice(sql, { kind: "pm", userId: context.userId }, invoiceId);
    }
  });

/**
 * One-click Residential / Commercial tag on a Property Record, with an optional
 * Company / Property Name. The shop that keeps the record, or the homeowner /
 * commercial owner who claimed it, can change it.
 */
export const updatePropertyType = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { propertyId: string; propertyType: "residential" | "commercial"; organizationName?: string | null }) =>
      input,
  )
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const { getSessionUser } = await import("@/lib/auth/verify.server");
    const session = await getSessionUser();
    const propertyId = String(data.propertyId ?? "").trim();
    if (!propertyId) throw new Error("Property not found");
    if (data.propertyType !== "commercial" && data.propertyType !== "residential") {
      throw new Error("Pick Residential or Commercial.");
    }
    const rows = await sql<Property>`select * from properties where id = ${propertyId} limit 1`;
    const property = rows[0];
    if (!property) throw new Error("Property not found");
    let allowed = property.homeowner_user_id === context.userId;
    if (!allowed) {
      try {
        const company = await companyFor(sql, context.userId, session?.email);
        allowed = company.id === property.company_id;
      } catch {
        allowed = false;
      }
    }
    if (!allowed) throw new Error("Property not found");
    const org =
      data.organizationName === undefined
        ? (property.organization_name ?? null)
        : data.organizationName?.trim().slice(0, 160) || null;
    await sql`
      update properties
      set property_type = ${data.propertyType}, organization_name = ${org}
      where id = ${property.id}
    `;
    return {
      ok: true as const,
      propertyId: property.id,
      propertyType: data.propertyType,
      organizationName: org,
    };
  });

function noteKind(value: unknown): NoteSourceKind {
  if (value === "line" || value === "message") return value;
  throw new Error("Unknown note.");
}

/**
 * Shop answers one customer note (a line change request or a customer message).
 * The answer is saved on the note, posted to the notes thread, and emailed to
 * the customer the same way a shop note is.
 */
export const answerProposalNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(
    (input: { proposalId: string; kind: NoteSourceKind; noteId: string; answer: string }) => input,
  )
  .handler(async ({ context, data }) => {
    const { sql, company, actor } = await shopForWorkOrders(context.userId);
    const kind = noteKind(data.kind);
    const { message } = await answerCustomerNote(sql, {
      companyId: company.id,
      proposalId: data.proposalId,
      kind,
      noteId: data.noteId,
      answer: data.answer,
      actor,
      shopName: company.name,
    });
    let emailed = false;
    try {
      const proposal = (
        await sql<Proposal>`select * from proposals where id = ${data.proposalId} limit 1`
      )[0];
      if (proposal) {
        const { getSessionUser } = await import("@/lib/auth/verify.server");
        const session = await getSessionUser();
        const sent = await notifyEstimateReview(
          sql,
          proposal,
          `${company.name} answered a note on ${proposal.title}: ${message}`,
          "file",
          session?.email ? [session.email] : [],
        );
        emailed = sent.emailed > 0;
      }
    } catch (err) {
      console.error("[notes] answer notify failed", err);
    }
    return { ok: true as const, emailed, notes: await loadCustomerNotes(sql, data.proposalId) };
  });

/**
 * Shop confirms one customer note as handled, after it has an answer. A line
 * change request becomes "Change Request Accepted", which lets the customer's
 * online Accept go through. Never changes the work order status.
 */
export const confirmProposalNote = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { proposalId: string; kind: NoteSourceKind; noteId: string }) => input)
  .handler(async ({ context, data }) => {
    const { sql, company, actor } = await shopForWorkOrders(context.userId);
    await confirmCustomerNote(sql, {
      companyId: company.id,
      proposalId: data.proposalId,
      kind: noteKind(data.kind),
      noteId: data.noteId,
      actor,
    });
    return { ok: true as const, notes: await loadCustomerNotes(sql, data.proposalId) };
  });

export type { CustomerNote };
