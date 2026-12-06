/* emails.ts: the transactional emails the platform sends, built from the shared Cosmos email
   design (src/lib/cosmos-email.ts, the same kit the community server and the explorer use).
   Pure: nothing here reads the environment, so the unit suite renders them directly. */
import {
  ASTRONAUT_PHONE,
  button,
  emailImage,
  emailLayout,
  eyebrow,
  fine,
  heading,
  hero,
  linkFallback,
  paragraph,
} from "@/lib/cosmos-email";

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const FALLBACK = "Button not working? Paste this link into your browser:";
const PRIVACY = { label: "Privacy and terms", href: "https://cosmospay.lat/tos" };

/* `**` is the kit's only markup; a name someone typed must not switch bold on or off. */
const plain = (s: string) => s.replace(/\*\*/g, "*\u200b*");

export function renderInvitationEmail(v: { org: string; inviter: string; url: string; email: string; days: number }): RenderedEmail {
  const org = plain(v.org);
  const inviter = plain(v.inviter);
  const subject = `You're invited to join ${v.org} on Cosmos Pay`;
  const html = emailLayout(
    {
      lang: "en",
      title: subject,
      preheader: `Accept the invitation within ${v.days} days.`,
      label: "Developers",
      footer: {
        reason: `You received this email because ${inviter} invited you to their organization on Cosmos Pay. If you weren't expecting it, you can ignore it.`,
        links: [PRIVACY],
      },
    },
    hero(
      eyebrow("Team invitation") +
        heading(`You're invited to ${v.org}`) +
        paragraph(`**${inviter}** invited you to join the **${org}** organization on Cosmos Pay.`, 0),
      emailImage(ASTRONAUT_PHONE),
    ) +
      button("Accept invitation", v.url) +
      fine(`The link expires in ${v.days} days. Sign in with **${plain(v.email)}** to accept it.`, 18) +
      linkFallback(v.url, FALLBACK),
  );
  const text = [
    `${v.inviter} invited you to join "${v.org}" on Cosmos Pay.`,
    "",
    `Accept your invitation: ${v.url}`,
    "",
    `This link expires in ${v.days} days. Sign in with ${v.email} to accept.`,
  ].join("\n");
  return { subject, html, text };
}

/* Terms-of-service acceptance email for a fiat (onramp/offramp) receiver. The account
   stays inactive until the terms at `url` are accepted. */
export function renderTosEmail(v: { name: string; url: string }): RenderedEmail {
  const subject = "Accept the terms of service to activate your Cosmos Pay account";
  const html = emailLayout(
    {
      lang: "en",
      title: subject,
      preheader: "Your account stays inactive until you accept them.",
      label: "Developers",
      footer: {
        reason: "You received this email because a local currency payments account was registered with this address.",
        links: [PRIVACY],
      },
    },
    eyebrow("Local currency account") +
      heading("One step left to activate your account") +
      paragraph(
        `Hi ${plain(v.name)}, to activate your account for local currency deposits and withdrawals, review and accept the terms of service.`,
      ) +
      button("Review and accept", v.url) +
      fine("Your account stays inactive until you accept them. If you weren't expecting this email, ignore it.", 18) +
      linkFallback(v.url, FALLBACK),
  );
  const text = [
    `Hi ${v.name},`,
    "",
    `To activate your account for fiat onramp/offramp, review and accept the terms of service:`,
    v.url,
    "",
    `Your account stays inactive until you accept. If you weren't expecting this, ignore this email.`,
    "",
    "The Cosmos Pay team",
  ].join("\n");
  return { subject, html, text };
}
