import type { Server as HttpServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { config } from "../../config";
import { logger } from "../../lib/logger";
import { signPayload, verifySignedPayload } from "../../lib/signature";
import { db } from "../../lib/supabase";
import {
  attachAudioSink,
  endRealtimeSession,
  getActiveSession,
  startRealtimeSession,
} from "./session";

export const MEDIA_STREAM_PATH = "/api/voice/media-stream";

interface MediaStreamState {
  callRequestId: string;
  streamSid: string | null;
  sessionRequested: boolean;
}

const wss = new WebSocketServer({ noServer: true });
const states = new WeakMap<WebSocket, MediaStreamState>();

function markAnswered(callRequestId: string) {
  const now = new Date().toISOString();
  void db()
    .from("call_requests")
    .update({ status: "answered", updated_at: now })
    .eq("id", callRequestId)
    .in("status", ["ringing", "processing", "queued"])
    .then(() => undefined);
  void db()
    .from("call_logs")
    .update({ status: "answered", answered_at: now })
    .eq("call_request_id", callRequestId)
    .then(() => undefined);
}

function handleStart(ws: WebSocket, message: any) {
  const state = states.get(ws);
  if (!state) return;
  state.streamSid = message.start?.streamSid ?? null;
  markAnswered(state.callRequestId);
  attachAudioSink(state.callRequestId, (payload) => {
    if (ws.readyState === ws.OPEN && state.streamSid) {
      ws.send(
        JSON.stringify({
          event: "media",
          streamSid: state.streamSid,
          media: { payload },
        }),
      );
    }
  });
  logger.info({ callRequestId: state.callRequestId }, "Media stream attached to AI session");
}

async function ensureSession(callRequestId: string): Promise<boolean> {
  try {
    await startRealtimeSession({
      callRequestId,
      userId: "",
      campaignId: null,
      customerNumber: "",
    });
    return true;
  } catch (error) {
    logger.error(
      { err: error, callRequestId },
      "Failed to start realtime session from media stream",
    );
    return false;
  }
}

function handleMedia(ws: WebSocket, message: any) {
  const state = states.get(ws);
  if (!state) return;
  const payload = message.media?.payload;
  if (!payload) return;

  if (!state.sessionRequested) {
    state.sessionRequested = true;
    void ensureSession(state.callRequestId);
  }

  // Audio may arrive before the upstream session finishes connecting; the
  // active-session lookup simply no-ops until it exists.
  getActiveSession(state.callRequestId)?.session.pushCustomerAudio(payload);
}

function handleStop(ws: WebSocket) {
  const state = states.get(ws);
  if (!state) return;
  logger.info({ callRequestId: state.callRequestId }, "Media stream stopped");
  void endRealtimeSession(state.callRequestId, "media_stream_stopped");
}

/**
 * Attach the telephony media-stream bridge to the API HTTP server. The bridge
 * accepts websocket connections on `/api/voice/media-stream` from the telephony
 * provider (Twilio Media Streams protocol) and pipes audio both ways between
 * the call and the OpenAI Realtime session.
 *
 * Auth: `callRequestId` + `token` query params, where `token` is an HMAC of the
 * call id using the voice media secret, issued by the telephony adapter when
 * the realtime call is created.
 */
export function attachMediaBridge(server: HttpServer): void {
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);
    if (url.pathname !== MEDIA_STREAM_PATH) return;

    const callRequestId = url.searchParams.get("callRequestId");
    const token = url.searchParams.get("token");
    const secret = config.voice.mediaStreamSecret;
    if (!callRequestId || !token || !secret || !verifySignedPayload(secret, callRequestId, token)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      states.set(ws, { callRequestId, streamSid: null, sessionRequested: false });
      ws.on("message", (raw) => {
        let message: any;
        try {
          message = JSON.parse(raw.toString());
        } catch {
          return;
        }
        switch (message?.event) {
          case "start":
            handleStart(ws, message);
            break;
          case "media":
            handleMedia(ws, message);
            break;
          case "stop":
            handleStop(ws);
            break;
          default:
            break;
        }
      });
      ws.on("close", () => handleStop(ws));
      ws.on("error", (error) => {
        logger.warn({ err: error }, "Media stream websocket error");
      });
    });
  });
}

/** HMAC token that authorizes a telephony leg to attach to a call's AI session. */
export function createMediaStreamToken(callRequestId: string): string | null {
  const secret = config.voice.mediaStreamSecret;
  if (!secret) return null;
  return signPayload(secret, callRequestId);
}
