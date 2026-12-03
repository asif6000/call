import { normalizeBdPhone } from "@voicebridge/shared";
import { db } from "../lib/supabase";
import { ValidationError } from "../lib/errors";

export interface ConsentState {
  granted: boolean;
  blocked: boolean;
  source: string | null;
  reason: string;
}

export async function isNumberBlocked(phone: string): Promise<boolean> {
  const normalized = normalizeBdPhone(phone);
  const value = normalized.ok ? normalized.e164 : phone;
  const { data, error } = await db()
    .from("blocked_numbers")
    .select("id")
    .eq("phone_number", value)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function getConsentState(
  userId: string,
  phone: string,
): Promise<ConsentState> {
  const normalized = normalizeBdPhone(phone);
  if (!normalized.ok) {
    throw new ValidationError(normalized.reason);
  }
  const e164 = normalized.e164;

  if (await isNumberBlocked(e164)) {
    return {
      granted: false,
      blocked: true,
      source: "blocked_numbers",
      reason: "Recipient is on the Do Not Call / blocked list",
    };
  }

  const { data: latestConsent, error: consentError } = await db()
    .from("consent_records")
    .select("consent_status, consent_source, consent_timestamp, revoked_at")
    .eq("user_id", userId)
    .eq("phone_number", e164)
    .order("consent_timestamp", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (consentError) throw consentError;

  if (latestConsent) {
    if (latestConsent.consent_status === "granted" && !latestConsent.revoked_at) {
      return {
        granted: true,
        blocked: false,
        source: latestConsent.consent_source,
        reason: "Consent on file",
      };
    }
    return {
      granted: false,
      blocked: false,
      source: latestConsent.consent_source,
      reason: "Recipient consent was revoked",
    };
  }

  const { data: contact, error: contactError } = await db()
    .from("contacts")
    .select("consent_status, consent_timestamp")
    .eq("user_id", userId)
    .eq("phone_number", e164)
    .maybeSingle();
  if (contactError) throw contactError;

  if (contact?.consent_status === "granted" && contact.consent_timestamp) {
    return {
      granted: true,
      blocked: false,
      source: "contact_record",
      reason: "Consent on file (contact)",
    };
  }

  return {
    granted: false,
    blocked: false,
    source: null,
    reason: "No documented recipient consent. Record consent before calling.",
  };
}

export async function grantConsent(input: {
  userId: string;
  phone: string;
  source: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const normalized = normalizeBdPhone(input.phone);
  if (!normalized.ok) throw new ValidationError(normalized.reason);
  const now = new Date().toISOString();

  const { error: recordError } = await db().from("consent_records").insert({
    user_id: input.userId,
    phone_number: normalized.e164,
    consent_status: "granted",
    consent_source: input.source,
    consent_timestamp: now,
    metadata: input.metadata ?? null,
  });
  if (recordError) throw recordError;

  const { error: contactError } = await db()
    .from("contacts")
    .update({
      consent_status: "granted",
      consent_timestamp: now,
    })
    .eq("user_id", input.userId)
    .eq("phone_number", normalized.e164);
  if (contactError) throw contactError;
}

export async function revokeConsent(input: {
  userId: string;
  phone: string;
  source: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const normalized = normalizeBdPhone(input.phone);
  if (!normalized.ok) throw new ValidationError(normalized.reason);
  const now = new Date().toISOString();

  const { error: recordError } = await db().from("consent_records").insert({
    user_id: input.userId,
    phone_number: normalized.e164,
    consent_status: "revoked",
    consent_source: input.source,
    consent_timestamp: now,
    revoked_at: now,
    metadata: input.metadata ?? null,
  });
  if (recordError) throw recordError;

  const { error: contactError } = await db()
    .from("contacts")
    .update({ consent_status: "revoked" })
    .eq("user_id", input.userId)
    .eq("phone_number", normalized.e164);
  if (contactError) throw contactError;
}

export async function blockNumber(input: {
  phone: string;
  reason: string;
  blockedBy?: string | null;
}): Promise<void> {
  const normalized = normalizeBdPhone(input.phone);
  if (!normalized.ok) throw new ValidationError(normalized.reason);
  const { error } = await db()
    .from("blocked_numbers")
    .upsert(
      {
        phone_number: normalized.e164,
        reason: input.reason,
        blocked_by: input.blockedBy ?? null,
      },
      { onConflict: "phone_number" },
    );
  if (error) throw error;
}

export async function unblockNumber(phone: string): Promise<void> {
  const normalized = normalizeBdPhone(phone);
  if (!normalized.ok) throw new ValidationError(normalized.reason);
  const { error } = await db()
    .from("blocked_numbers")
    .delete()
    .eq("phone_number", normalized.e164);
  if (error) throw error;
}

/**
 * Global opt-out (SMS STOP). Blocks the number platform-wide and revokes
 * every contact/consent record tied to it.
 */
export async function optOutNumber(input: {
  phone: string;
  source: string;
  reason?: string;
}): Promise<void> {
  const normalized = normalizeBdPhone(input.phone);
  if (!normalized.ok) throw new ValidationError(normalized.reason);
  const now = new Date().toISOString();

  await blockNumber({
    phone: normalized.e164,
    reason: input.reason ?? "Recipient opted out via STOP",
  });

  const { error: contactsError } = await db()
    .from("contacts")
    .update({ consent_status: "revoked" })
    .eq("phone_number", normalized.e164);
  if (contactsError) throw contactsError;

  const { error: recordError } = await db().from("consent_records").insert({
    user_id: null,
    phone_number: normalized.e164,
    consent_status: "revoked",
    consent_source: input.source,
    consent_timestamp: now,
    revoked_at: now,
  });
  if (recordError) throw recordError;
}
