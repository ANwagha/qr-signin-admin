"use client";

import { fromLibrary, type FormDef, type FormResponse } from "@/lib/forms";
import { makePhoto, placeholderImage } from "@/lib/photo";
import { CONSENT_VERSION, EMPTY, update, uid, type CheckIn, type Person, type Photo, type Site } from "@/lib/store";

// Northshore Builders: a made-up company for demos. Photos are placeholders, never real people.

const SITES: Site[] = [
  { id: "site-lonsdale", slug: "lonsdale-tower", name: "Lonsdale Tower", address: "1200 Lonsdale Ave, North Vancouver, BC", lat: 49.3205, lng: -123.0731, radiusM: 150 },
  { id: "site-brentwood", slug: "brentwood-yard", name: "Brentwood Yard", address: "4500 Still Creek Dr, Burnaby, BC", lat: 49.2645, lng: -123.0012, radiusM: 200 },
];

const COLORS = ["#C6F432", "#FF5C8A", "#F5F5F0", "#9AD0FF", "#FFD27A"];
const initials = (n: string) => n.split(" ").map((w) => w[0]).join("");

function person(name: string, employer: string, role: Person["role"]): Person {
  return { id: `p-${name.split(" ")[0].toLowerCase()}`, name, employer, phone: "604-555-0100", role, consentVersion: CONSENT_VERSION };
}

/** Answer a form: every question gets its "all clear" answer unless overridden by label. */
function answer(form: FormDef, overrides: Record<string, unknown> = {}, photoIds: string[] = []): FormResponse {
  let p = 0;
  const answers: FormResponse["answers"] = {};
  for (const q of form.questions) {
    const o = Object.entries(overrides).find(([k]) => q.label.startsWith(k));
    if (o) answers[q.id] = o[1] as never;
    else if (q.type === "yesno") answers[q.id] = q.flag?.yesno === undefined ? true : !q.flag.yesno;
    else if (q.type === "multi") answers[q.id] = [q.options?.[0] ?? "", q.options?.[1] ?? ""].filter(Boolean);
    else if (q.type === "choice") answers[q.id] = q.options?.[0] ?? null;
    else if (q.type === "number") answers[q.id] = 0;
    else if (q.type === "photo") answers[q.id] = photoIds[p++] ?? null;
    else answers[q.id] = q.required ? "Framing, level 6" : "";
  }
  return { formId: form.id, name: form.name, questions: form.questions, answers };
}

export async function loadDemo() {
  const now = Date.now();
  const at = (minsAgo: number) => new Date(now - minsAgo * 60_000).toISOString();

  const fit = fromLibrary("Fit for work");
  const ppe = fromLibrary("PPE check");
  const end = fromLibrary("End of shift");
  const forms = [fit, ppe, end];

  const owner = person("Priya Shah", "Northshore Builders", "safety_manager");
  const sup = person("Marco Diaz", "Northshore Builders", "supervisor");
  const jas = person("Jas Gill", "Northshore Builders", "worker");
  const leo = person("Leo Park", "Northshore Builders", "worker");
  const dana = person("Dana Kim", "Northshore Builders", "worker");
  const ana = person("Ana Ruiz", "Volt Electric Ltd.", "subcontractor");
  const sam = person("Sam Okafor", "City of North Vancouver", "visitor");
  const people = [owner, sup, jas, leo, dana, ana, sam];

  const sig = placeholderImage("signed", "#FFFFFF");
  const ok = { status: "verified" as const, distanceM: 40, accuracyM: 12, reason: "Within the site boundary" };

  async function shift(
    p: Person,
    i: number,
    opts: { inMins: number; outMins?: number; site?: number; fitOverrides?: Record<string, unknown>; flagged?: boolean; reviewed?: boolean; incident?: boolean },
  ): Promise<CheckIn> {
    const ppePhoto: Photo = await makePhoto("compliance", "Photo of your PPE", placeholderImage("PPE (demo)", "#2A2A2A", "#F5F5F0"));
    const site = SITES[opts.site ?? 0];
    return {
      id: uid(),
      siteId: site.id,
      personId: p.id,
      inAt: at(opts.inMins),
      outAt: opts.outMins !== undefined ? at(opts.outMins) : null,
      selfie: await makePhoto("identity", "Selfie", placeholderImage(initials(p.name), COLORS[i % COLORS.length])),
      presence: opts.flagged ? { status: "flagged", distanceM: 3100, accuracyM: 25, reason: `3.1 km from ${site.name}` } : ok,
      forms: [answer(fit, opts.fitOverrides), answer(ppe, {}, [ppePhoto.id])],
      outForms: opts.outMins !== undefined ? [answer(end, opts.incident ? { "Any incidents": true } : {})] : [],
      visitor: null,
      photos: [ppePhoto],
      signature: sig,
      review: opts.reviewed
        ? { selfie: "approved", countersignedAt: at(opts.inMins - 10), countersignedBy: owner.name }
        : { selfie: "pending", countersignedAt: null, countersignedBy: null },
    };
  }

  const checkIns: CheckIn[] = [
    await shift(sup, 1, { inMins: 260, reviewed: true }),
    await shift(jas, 0, { inMins: 232 }),
    await shift(ana, 3, { inMins: 215 }),
    await shift(leo, 2, { inMins: 190, flagged: true }),
    await shift(dana, 4, { inMins: 170, site: 1, fitOverrides: { "Are you fit": false } }),
    await shift(person("Tom Nguyen", "Northshore Builders", "worker"), 2, { inMins: 600, outMins: 120, incident: true, reviewed: true }),
    {
      id: uid(),
      siteId: SITES[0].id,
      personId: sam.id,
      inAt: at(95),
      outAt: at(40),
      selfie: await makePhoto("identity", "Selfie", placeholderImage(initials(sam.name), COLORS[2])),
      presence: ok,
      forms: [],
      outForms: [],
      visitor: { visiting: owner.name, purpose: "Building inspection", rulesAck: true },
      photos: [],
      signature: null,
      review: { selfie: "approved", countersignedAt: null, countersignedBy: null },
    },
  ];
  people.push(person("Tom Nguyen", "Northshore Builders", "worker"));
  checkIns.push(...(await history(now, [sup, jas, leo, dana, ana, people[people.length - 1]], { fit, ppe, end, sig, ok, owner })));

  update(() => ({
    ...EMPTY,
    company: {
      id: "co-northshore",
      name: "Northshore Builders",
      ownerName: owner.name,
      ownerEmail: "priya@northshore.example",
      plan: "trial",
      trialEndsAt: new Date(now + 22 * 86_400_000).toISOString(),
      createdAt: new Date(now - 8 * 86_400_000).toISOString(),
      demo: true,
    },
    sites: SITES,
    people,
    forms,
    invites: [],
    checkIns,
    me: null,
  }));
}

/**
 * Four weeks of finished shifts before today, so the dashboard charts have something to show.
 * Weekdays have most of the crew, Saturdays a few, Sundays nobody. All past records are already
 * reviewed and countersigned, so they don't fill the review queue. Seeded, so every load matches.
 */
async function history(
  now: number,
  crew: Person[],
  ctx: { fit: FormDef; ppe: FormDef; end: FormDef; sig: string; ok: CheckIn["presence"]; owner: Person },
): Promise<CheckIn[]> {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const selfies = await Promise.all(crew.map((p, i) => makePhoto("identity", "Selfie", placeholderImage(initials(p.name), COLORS[i % COLORS.length]))));
  const ppePhoto = await makePhoto("compliance", "Photo of your PPE", placeholderImage("PPE (demo)", "#2A2A2A", "#F5F5F0"));
  const out: CheckIn[] = [];
  const today = new Date(now);
  for (let daysAgo = 28; daysAgo >= 1; daysAgo--) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo);
    const weekday = day.getDay();
    if (weekday === 0) continue;
    crew.forEach((p, i) => {
      if (weekday === 6 ? i > 2 || rand() < 0.3 : rand() < 0.12) return; // days off
      const start = day.getTime() + (6.5 * 60 + Math.round(rand() * 75)) * 60_000; // 6:30–7:45
      const len = (weekday === 6 ? 5 : 8) * 60 + Math.round(rand() * 120 - 30); // minutes
      const roll = rand();
      const site = SITES[p.id === "p-dana" || (p.id === "p-ana" && roll > 0.6) ? 1 : 0];
      const unfit = roll < 0.04;
      const far = roll > 0.96;
      const signedAt = new Date(start + 30 * 60_000).toISOString();
      out.push({
        id: uid(),
        siteId: site.id,
        personId: p.id,
        inAt: new Date(start).toISOString(),
        outAt: new Date(start + len * 60_000).toISOString(),
        selfie: selfies[i],
        presence: far ? { status: "flagged", distanceM: 2400, accuracyM: 30, reason: `2.4 km from ${site.name}` } : ctx.ok,
        forms: [answer(ctx.fit, unfit ? { "Are you fit": false } : {}), answer(ctx.ppe, {}, [ppePhoto.id])],
        outForms: [answer(ctx.end)],
        visitor: null,
        photos: [ppePhoto],
        signature: ctx.sig,
        review: { selfie: "approved", countersignedAt: signedAt, countersignedBy: ctx.owner.name },
      });
    });
  }
  return out;
}
