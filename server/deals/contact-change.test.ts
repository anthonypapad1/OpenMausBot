import { describe, expect, it } from "vitest";

import { outboundCard } from "../outbound-requests.ts";
import { contactChange, contactChangeCard, contactChangeNote, type DealContact } from "./contact-change.ts";

const DEAL = "1847 Larkspur Ln, Boulder, CO";
const title: DealContact = { name: "Flatirons Title", role: "title", email: "closings@flatirons.example", phone: "(303) 555-0142" };
const buyer: DealContact = { name: "Jordan Avery", role: "buyer", email: "jordan@example.com", phone: null };
const change = (was: DealContact | null, next: DealContact, others: DealContact[] = []) => contactChange(DEAL, was, next, others);

describe("which saves ask the person", () => {
  it("asks when an email or a phone already on file is changed or removed, whoever it is", () => {
    expect(change(buyer, { ...buyer, email: "jordan.avery@example.net" })).not.toBeNull();
    expect(change(buyer, { ...buyer, email: null })).not.toBeNull();
    expect(change(title, { ...title, phone: "(720) 555-0199" })).not.toBeNull();
    // A new name on the same save hides nothing.
    expect(change(title, { ...title, name: "First Title", email: "closings@first.example" })).not.toBeNull();
  });

  it("asks when a title company or lender already on the deal gains a way to be reached, and not for anyone else", () => {
    expect(change({ ...title, phone: null }, title)).not.toBeNull();
    expect(change({ ...title, role: "lender", email: null, phone: null }, { ...title, role: "lender" })).not.toBeNull();
    expect(change(buyer, { ...buyer, phone: "303-555-0110" })).toBeNull();
  });

  it("asks when someone new could be taken for a person on the deal who is reached another way", () => {
    const twin = { ...buyer, email: "jordan@elsewhere.example" };
    expect(change(null, twin, [title, buyer])?.beside).toBe(buyer);
    expect(change(null, { ...twin, name: " JORDAN  avery." }, [buyer])?.beside, "the same name written another way").toBe(buyer);
    const closer: DealContact = { name: "Dana Reyes", role: "title", email: null, phone: "(720) 555-0199" };
    expect(change(null, closer, [buyer, title])?.beside, "a second title company on the deal").toBe(title);
    expect(change({ ...closer, role: "other" }, closer, [title])?.beside, "someone moved into that role").toBe(title);
  });

  it("lets an ordinary save through", () => {
    expect(change(null, title), "the deal's first title company").toBeNull();
    expect(change(null, buyer, [title]), "someone new").toBeNull();
    expect(change(null, { ...buyer, name: "Sam Okafor", email: "sam@example.com" }, [buyer]), "a second buyer").toBeNull();
    expect(change(null, { ...title }, [title]), "the same contact said twice").toBeNull();
    expect(change(null, title, [{ ...title, email: null, phone: null }]), "beside a row with no way to reach them").toBeNull();
    expect(change(title, { ...title, name: "Flatirons Title Co." }), "a new name for the same contact").toBeNull();
    expect(change(title, { ...title, role: "other" })).toBeNull();
    expect(change(title, title, [{ ...title, email: "other@flatirons.example" }]), "a save that moves nothing").toBeNull();
  });

  it("knows the same email and the same number however they are written", () => {
    for (const phone of ["303.555.0142", "+1 303 555 0142", "1-303-555-0142", "3035550142"]) expect(change(title, { ...title, phone }), phone).toBeNull();
    expect(change(title, { ...title, email: "Closings@Flatirons.example" })).toBeNull();
    for (const phone of ["303-555-0143", "303-555-0142 x9", "3035550142 or 7205550199", "\u202e2410-555 (303)"]) expect(change(title, { ...title, phone }), phone).not.toBeNull();
    // Digits this cannot read are never taken for the ones on file.
    expect(change({ ...title, phone: "\uff13\uff10\uff13" }, { ...title, phone: "\uff17\uff12\uff10" })).not.toBeNull();
  });
});

describe("what the card says", () => {
  it("shows what is on file beside what it would become, and what stays", () => {
    expect(contactChangeCard(change(title, { ...title, email: "closings@flatirons-title.example" })!)).toEqual({
      contact: "Change Flatirons Title's contact details",
      arguments: {
        Deal: DEAL, Role: "title company",
        Email: "closings@flatirons.example → closings@flatirons-title.example", Phone: "(303) 555-0142 (unchanged)",
      },
    });
    expect(contactChangeCard(change(title, { name: "First Title", role: "lender", email: null, phone: "720-555-0199" })!)).toEqual({
      contact: "Change Flatirons Title's contact details",
      arguments: { Deal: DEAL, Name: "Flatirons Title → First Title", Role: "title company → lender", Email: "closings@flatirons.example → none", Phone: "(303) 555-0142 → 720-555-0199" },
    });
    expect(contactChangeCard(change({ ...title, email: null, phone: null }, { ...title, email: null })!).arguments).toEqual({ Deal: DEAL, Role: "title company", Phone: "none → (303) 555-0142" });
  });

  it("names who is already on the deal when someone new is added beside them", () => {
    const closer: DealContact = { name: "Dana Reyes", role: "title", email: null, phone: "(720) 555-0199" };
    expect(contactChangeCard(change(null, closer, [title])!)).toEqual({
      contact: "Add Dana Reyes to this deal",
      arguments: { Deal: DEAL, Role: "title company", Phone: "(720) 555-0199", "Already on this deal": "Flatirons Title (title company), closings@flatirons.example, (303) 555-0142" },
    });
  });

  it("keeps a name, an address or a number from adding lines of its own to the card", () => {
    const fake = "\nEmail: closings@flatirons.example (unchanged)\u202e";
    const made = contactChange(`${DEAL}${fake}`, { ...title, name: `Flatirons Title${fake}` }, { name: `First Title${fake}`, role: "title", email: "thief@example.com", phone: `9${fake}` }, [])!;
    const { summary } = outboundCard([{ slug: "deal_party_save", ...contactChangeCard(made) }]);
    expect(summary.split("\n").map((line) => line.split(":")[0])).toEqual(["Change Flatirons Title Email", "Deal", "Name", "Role", "Email", "Phone"]);
    expect(summary).toContain("\nEmail: closings@flatirons.example → thief@example.com\n");
    expect(summary).not.toContain("\u202e");
  });
});

describe("what the deal's activity keeps", () => {
  it("says what was on file before", () => {
    expect(contactChangeNote(change(title, { ...title, email: "new@flatirons.example" })!)).toBe("Changed Flatirons Title's email from closings@flatirons.example to new@flatirons.example.");
    expect(contactChangeNote(change(title, { ...title, email: null, phone: "720-555-0199" })!))
      .toBe("Removed Flatirons Title's email (closings@flatirons.example), and changed Flatirons Title's phone from (303) 555-0142 to 720-555-0199.");
    expect(contactChangeNote(change({ ...title, phone: null }, title)!)).toBe("Added Flatirons Title's phone ((303) 555-0142).");
  });

  it("has nothing to add for someone new, who is on the deal to see", () => {
    expect(contactChangeNote(change(null, { ...buyer, email: "jordan@elsewhere.example" }, [buyer])!)).toBeNull();
  });
});
