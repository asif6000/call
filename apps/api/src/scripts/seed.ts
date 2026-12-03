import { normalizeBdPhone } from "@voicebridge/shared";
import { config } from "../config";
import { db, getSupabaseAdmin } from "../lib/supabase";
import { applyWalletTransaction, getWallet } from "../services/wallet";
import { updateSettings } from "../services/settings";

async function findUserByEmail(email: string): Promise<any | null> {
  const admin = getSupabaseAdmin();
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const found = data.users.find(
      (user) => user.email?.toLowerCase() === email.toLowerCase(),
    );
    if (found) return found;
    if (data.users.length < 1000) return null;
  }
  return null;
}

async function ensureAdminUser(): Promise<{ id: string; email: string }> {
  const email = config.seed.adminEmail;
  const password = config.seed.adminPassword;
  const fullName = config.seed.adminName ?? "System Admin";
  if (!email || !password) {
    throw new Error("SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD are required");
  }
  if (password.length < 8) {
    throw new Error("SEED_ADMIN_PASSWORD must be at least 8 characters");
  }

  const admin = getSupabaseAdmin();
  let user = await findUserByEmail(email);

  if (!user) {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    });
    if (error) throw error;
    user = data.user;
    console.log(`Created auth user ${email}`);
  } else {
    const { error } = await admin.auth.admin.updateUserById(user.id, {
      password,
      email_confirm: true,
      user_metadata: { ...(user.user_metadata ?? {}), full_name: fullName },
    });
    if (error) throw error;
    console.log(`Updated existing auth user ${email}`);
  }

  const { error: profileError } = await db()
    .from("profiles")
    .upsert(
      {
        id: user.id,
        email,
        full_name: fullName,
        role: "admin",
      },
      { onConflict: "id" },
    );
  if (profileError) throw profileError;

  return { id: user.id, email };
}

async function ensureWallet(userId: string): Promise<void> {
  const balance = Number(config.seed.walletBalance ?? 0);
  await getWallet(userId);
  if (!Number.isFinite(balance) || balance <= 0) return;
  await applyWalletTransaction({
    userId,
    amount: Math.round(balance * 100) / 100,
    type: "topup",
    idempotencyKey: `seed:wallet:${userId}`,
    referenceId: "seed:initial-credit",
    description: "Seed initial wallet credit",
  });
  console.log(`Ensured seed wallet credit of ${balance}`);
}

async function ensureSender(userId: string): Promise<string | null> {
  const raw = config.seed.senderNumber;
  if (!raw) return null;
  const phone = normalizeBdPhone(raw);
  if (!phone.ok) throw new Error(`Invalid SEED_SENDER_NUMBER: ${phone.reason}`);

  const { data, error } = await db()
    .from("authorized_senders")
    .upsert(
      {
        user_id: userId,
        phone_number: phone.e164,
        label: "Seed sender",
        is_active: true,
      },
      { onConflict: "phone_number" },
    )
    .select("*")
    .single();
  if (error) throw error;
  console.log(`Authorized sender ${data.phone_number}`);
  return data.phone_number;
}

async function ensureRecipient(userId: string): Promise<string | null> {
  const raw = config.seed.recipientNumber;
  if (!raw) return null;
  const phone = normalizeBdPhone(raw);
  if (!phone.ok) throw new Error(`Invalid SEED_RECIPIENT_NUMBER: ${phone.reason}`);
  const now = new Date().toISOString();

  const { error: contactError } = await db()
    .from("contacts")
    .upsert(
      {
        user_id: userId,
        name: "Seed Recipient",
        phone_number: phone.e164,
        consent_status: "granted",
        consent_timestamp: now,
        notes: "Development seed contact with recorded test consent",
      },
      { onConflict: "user_id,phone_number" },
    );
  if (contactError) throw contactError;

  const { data: existingConsent, error: consentLookupError } = await db()
    .from("consent_records")
    .select("id")
    .eq("user_id", userId)
    .eq("phone_number", phone.e164)
    .eq("consent_source", "seed_development")
    .maybeSingle();
  if (consentLookupError) throw consentLookupError;

  if (!existingConsent) {
    const { error: consentError } = await db().from("consent_records").insert({
      user_id: userId,
      phone_number: phone.e164,
      consent_status: "granted",
      consent_source: "seed_development",
      consent_timestamp: now,
      metadata: { seeded: true },
    });
    if (consentError) throw consentError;
  }

  console.log(`Consented seed recipient ${phone.e164}`);
  return phone.e164;
}

async function ensureSettings(userId: string): Promise<void> {
  await updateSettings(
    {
      "system.organization_name": "VoiceBridge",
      "calls.max_message_chars": String(config.tts.maxChars),
      "voice.chars_per_second": String(config.tts.charsPerSecond),
    },
    userId,
  );
}

async function main() {
  if (!config.supabase.configured) {
    throw new Error(
      "Supabase is not configured. Set NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.",
    );
  }
  if (config.isProduction) {
    throw new Error("The seed script is disabled in production");
  }

  console.log(`Seeding VoiceBridge (${config.env})…`);
  const adminUser = await ensureAdminUser();
  await ensureWallet(adminUser.id);
  const sender = await ensureSender(adminUser.id);
  const recipient = await ensureRecipient(adminUser.id);
  await ensureSettings(adminUser.id);

  console.log("");
  console.log("Seed complete.");
  console.log(`  Admin email:  ${adminUser.email}`);
  console.log(`  Admin role:   admin`);
  console.log(`  Sender:       ${sender ?? "not configured"}`);
  console.log(`  Recipient:    ${recipient ?? "not configured"}`);
  console.log(`  Wallet:       ${Number(config.seed.walletBalance ?? 0).toFixed(2)} ${config.telephony.currency}`);
  console.log("");
  console.log("Sign in at the web app with SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.");
}

main().catch((error) => {
  console.error("Seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
