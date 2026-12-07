import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderInvitationEmail, renderTosEmail } from '@/lib/emails';
import { EMAIL_ASSETS } from '@/lib/cosmos-email';

const INVITE = { org: 'Acme Labs', inviter: 'Martina Gómez', url: 'https://dev.cosmospay.lat/invite/abc123', email: 'hola@acme.dev', days: 7 };

test('the invitation names the organization, who invited and the link', () => {
  const mail = renderInvitationEmail(INVITE);
  assert.equal(mail.subject, "You're invited to join Acme Labs on Cosmos Pay");
  assert.ok(mail.html.startsWith('<!doctype html>'));
  assert.ok(mail.html.includes('Acme Labs') && mail.html.includes('Martina Gómez'));
  assert.ok(mail.html.includes('href="https://dev.cosmospay.lat/invite/abc123"'));
  assert.ok(mail.html.includes('7 days'));
  assert.ok(mail.text.includes(INVITE.url));
});

test('the invitation escapes what people typed: the organization, the inviter, the address', () => {
  const mail = renderInvitationEmail({ ...INVITE, org: '<img src=x onerror=alert(1)>', inviter: '<script>x</script>', email: 'a"b@c.d' });
  assert.ok(!mail.html.includes('<img src=x'));
  assert.ok(!mail.html.includes('<script>'));
  assert.ok(mail.html.includes('&lt;script&gt;x&lt;/script&gt;'));
  assert.ok(mail.html.includes('a&quot;b@c.d'));
});

test('a name with ** cannot switch bold on or off', () => {
  const mail = renderInvitationEmail({ ...INVITE, inviter: 'Mal** lory **x' });
  const strongs = mail.html.match(/<strong /g)?.length ?? 0;
  assert.equal(strongs, 3, 'inviter, organization and address, nothing more');
});

test('the terms email carries the link and its fallback', () => {
  const mail = renderTosEmail({ name: 'lucia', url: 'https://dev.cosmospay.lat/tos/abc' });
  assert.ok(mail.html.includes('Hi lucia'));
  assert.equal(mail.html.match(/https:\/\/dev\.cosmospay\.lat\/tos\/abc/g)?.length, 4, 'button (VML and link) and fallback (href and text)');
  assert.ok(mail.text.includes('https://dev.cosmospay.lat/tos/abc'));
});

test('emails load the logo from the public brand folder and support dark mode', () => {
  const { html } = renderTosEmail({ name: 'x', url: 'https://dev.cosmospay.lat/tos/abc' });
  assert.ok(EMAIL_ASSETS.startsWith('https://cosmospay.lat/'));
  assert.ok(html.includes(`${EMAIL_ASSETS}logo-ink.png`));
  assert.ok(html.includes('prefers-color-scheme:dark'));
  assert.ok(!html.includes('—'), 'no em dash');
});
