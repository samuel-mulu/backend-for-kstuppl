/** Credentials of the super administrator seeded into the isolated end-to-end database only. */
export const OWNER = { email: 'owner@kstuppl.test', password: 'Owner-E2E-Credential-2026!' };

/** The stand-in for Chapa and Geez SMS (tests/e2e/fake-services.mjs). */
export const FAKE_SERVICES_PORT = Number(process.env.E2E_CHAPA_PORT ?? Number(process.env.E2E_API_PORT ?? 4100) + 99);
const FAKE_SERVICES = `http://localhost:${FAKE_SERVICES_PORT}`;
const intl = (phone: string) => {
  const digits = phone.replace(/\D/g, '');
  return digits.startsWith('0') ? `251${digits.slice(1)}` : digits;
};

/** How many text messages a phone has received so far. */
export async function textsTo(phone: string): Promise<{ msg: string }[]> {
  const res = await fetch(`${FAKE_SERVICES}/test/sms?phone=${intl(phone)}`);
  return ((await res.json()) as { messages: { msg: string }[] }).messages;
}

/** Waits for a new SMS code to the phone (after `seen` earlier messages) and returns its 6 digits. */
export async function waitForCode(phone: string, seen: number) {
  for (let i = 0; i < 50; i++) {
    const code = (await textsTo(phone)).slice(seen).map((t) => /\b(\d{6})\b/.exec(t.msg)?.[1]).find(Boolean);
    if (code) return code;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`No code was texted to ${phone}`);
}
