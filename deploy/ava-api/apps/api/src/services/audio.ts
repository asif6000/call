import { config } from "../config";
import { db } from "../lib/supabase";
import { ProviderError } from "../lib/errors";
import type { SpeechResult } from "./tts/types";

export interface StoredAudio {
  id: string;
  storage_path: string;
  duration_seconds: number;
  mime_type: string;
  size_bytes: number;
  provider: string;
  voice_id: string;
}

export async function findCallAudio(callRequestId: string): Promise<StoredAudio | null> {
  const { data, error } = await db()
    .from("generated_audio")
    .select("*")
    .eq("call_request_id", callRequestId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { ...data, duration_seconds: Number(data.duration_seconds) };
}

export async function storeCallAudio(input: {
  callRequestId: string;
  userId: string;
  speech: SpeechResult;
}): Promise<StoredAudio> {
  const path = `${input.userId}/${input.callRequestId}/${Date.now()}.wav`;
  const { error: uploadError } = await db()
    .storage.from(config.supabase.audioBucket)
    .upload(path, input.speech.audio, {
      contentType: "audio/wav",
      cacheControl: "3600",
      upsert: false,
    });
  if (uploadError) {
    throw new ProviderError(
      "Failed to store generated audio in Supabase Storage",
      uploadError.message,
    );
  }

  const { data, error } = await db()
    .from("generated_audio")
    .insert({
      call_request_id: input.callRequestId,
      user_id: input.userId,
      storage_path: path,
      provider: input.speech.provider,
      voice_id: input.speech.voiceId,
      duration_seconds: input.speech.durationSeconds,
      mime_type: input.speech.mimeType,
      size_bytes: input.speech.audio.length,
    })
    .select("*")
    .single();
  if (error) throw error;

  return { ...data, duration_seconds: Number(data.duration_seconds) };
}

export async function createSignedAudioUrl(storagePath: string): Promise<string> {
  const { data, error } = await db()
    .storage.from(config.supabase.audioBucket)
    .createSignedUrl(storagePath, config.supabase.signedUrlTtl);
  if (error || !data?.signedUrl) {
    throw new ProviderError("Unable to create secure audio URL", error?.message);
  }
  return data.signedUrl;
}

export async function getCallAudioForUser(
  callRequestId: string,
  userId: string | null,
): Promise<{ audio: StoredAudio; url: string } | null> {
  let callQuery = db()
    .from("call_requests")
    .select("id,user_id")
    .eq("id", callRequestId);
  if (userId) callQuery = callQuery.eq("user_id", userId);
  const { data: call, error: callError } = await callQuery.maybeSingle();
  if (callError) throw callError;
  if (!call) return null;

  const audio = await findCallAudio(callRequestId);
  if (!audio) return null;
  const url = await createSignedAudioUrl(audio.storage_path);
  return { audio, url };
}
