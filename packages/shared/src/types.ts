import type {
  CallStatus,
  SmsProcessingStatus,
  SupportedLanguage,
} from "./constants";

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface CallRequest {
  id: string;
  user_id: string;
  sms_command_id: string | null;
  recipient_number: string;
  message: string;
  language: SupportedLanguage;
  voice_id: string;
  voice_speed: number;
  status: CallStatus;
  estimated_seconds: number | null;
  estimated_cost: number | null;
  held_amount: number | null;
  idempotency_key: string;
  provider: string | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
}

export interface CallLog {
  id: string;
  call_request_id: string;
  provider_call_id: string | null;
  status: CallStatus;
  duration_seconds: number | null;
  started_at: string | null;
  answered_at: string | null;
  ended_at: string | null;
  actual_cost: number | null;
  failure_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface SmsCommand {
  id: string;
  user_id: string | null;
  provider: string;
  provider_message_id: string;
  sender_number: string;
  recipient_number: string | null;
  message: string;
  command_type: "CALL" | "STOP" | "UNKNOWN";
  processing_status: SmsProcessingStatus;
  error_message: string | null;
  received_at: string;
  processed_at: string | null;
}

export interface VoiceOption {
  id: string;
  name: string;
  provider: string;
  language: SupportedLanguage;
  gender: "male" | "female" | "neutral";
  available: boolean;
}

export interface Contact {
  id: string;
  user_id: string;
  name: string;
  phone_number: string;
  consent_status: "granted" | "revoked" | "pending";
  consent_timestamp: string | null;
  created_at: string;
  updated_at: string;
}

export interface WalletTransaction {
  id: string;
  user_id: string;
  transaction_type:
    | "topup"
    | "call_reserve"
    | "call_charge"
    | "refund"
    | "adjustment";
  amount: number;
  balance_after: number;
  reference_id: string | null;
  description: string | null;
  created_at: string;
}
