/* contact-email.ts: the email the team receives from the gateway's contact form (posted to
   /contact, src/pages/payments/contact.ts), in the shared Cosmos email design. Kept apart from
   contact.ts on purpose: the docs project copies contact.ts for CONTACT_ADDRESS
   (docs/scripts/sync-portal-ui.mjs), and it has no copy of the email kit. */
import { button, details, emailLayout, eyebrow, heading, quote } from "@/lib/cosmos-email";
import type { ContactMessage, ContactTopic } from "@/lib/payments/contact";

const TOPIC_NAMES: Record<ContactTopic, string> = {
  start: "Getting started",
  integration: "Integration",
  pricing: "Plans and pricing",
  other: "Something else",
};

/** The email the team receives; the visitor's words go in as text (escaped in the HTML part). */
export function contactEmail(msg: ContactMessage, meta: { page: string; lang: string }): { subject: string; text: string; html: string } {
  const who = msg.company ? `${msg.name} (${msg.company})` : msg.name;
  const subject = `Payments contact: ${TOPIC_NAMES[msg.topic]}, ${who}`;
  const rows: [string, string][] = [
    ["Name", msg.name],
    ["Email", msg.email],
    ["Company", msg.company || "-"],
    ["Topic", TOPIC_NAMES[msg.topic]],
    ["Page", meta.page],
    ["Language", meta.lang],
  ];
  const text = `${rows.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${msg.message}\n`;
  const firstName = msg.name.split(/\s+/)[0] || msg.name;
  const html = emailLayout(
    {
      lang: "en",
      title: subject,
      preheader: msg.message.slice(0, 120),
      label: "Payments",
      footer: {
        reason: "Sent from the contact form on payments.cosmospay.lat. Replying to this email writes to the sender.",
      },
    },
    eyebrow("Contact form") +
      heading(`New message from ${msg.name}`) +
      details([
        { label: "Email", value: msg.email, href: `mailto:${msg.email}` },
        { label: "Company", value: msg.company || "-" },
        { label: "Topic", value: TOPIC_NAMES[msg.topic] },
        { label: "Page", value: meta.page, mono: true },
        { label: "Language", value: meta.lang },
      ]) +
      quote(msg.message) +
      button(`Reply to ${firstName}`, `mailto:${msg.email}`),
  );
  return { subject, text, html };
}
