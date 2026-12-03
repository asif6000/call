export interface Profile {
  id: string;
  full_name: string | null;
  email: string | null;
  role: "admin" | "operator";
  created_at?: string;
}

export interface Wallet {
  id: string;
  user_id: string;
  balance: number;
  currency: string;
  updated_at: string;
}

export interface MeResponse {
  profile: Profile | null;
  wallet: Wallet;
  role: "admin" | "operator";
}

export interface ProviderStatus {
  provider: string;
  configured: boolean;
  missing: string[];
}

export interface CallRow {
  id: string;
  user_id: string;
  sms_command_id: string | null;
  recipient_number: string;
  message: string;
  language: "bn" | "en";
  voice_id: string;
  voice_speed: number;
  status: string;
  requested_via: string;
  provider: string | null;
  estimated_seconds: number | null;
  estimated_cost: string | number | null;
  held_amount: string | number | null;
  actual_cost: string | number | null;
  error_message: string | null;
  created_at: string;
  updated_at: string;
  call_logs?: Array<{
    duration_seconds: number | null;
    actual_cost: number | string | null;
    provider_call_id: string | null;
    status: string;
  }>;
  log?: any;
  events?: any[];
  audio?: any;
  audio_url?: string | null;
  [key: string]: any;
}

export interface SmsRow {
  id: string;
  user_id: string | null;
  provider: string;
  provider_message_id: string;
  sender_number: string;
  recipient_number: string | null;
  message: string;
  command_type: string;
  processing_status: string;
  error_message: string | null;
  received_at: string;
  processed_at: string | null;
  [key: string]: any;
}

export interface Contact {
  id: string;
  user_id: string;
  name: string;
  phone_number: string;
  consent_status: "granted" | "revoked" | "pending";
  consent_timestamp: string | null;
  last_called_at: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  [key: string]: any;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface VoiceOption {
  id: string;
  name: string;
  provider: string;
  language: "bn" | "en";
  gender: "male" | "female" | "neutral";
  available: boolean;
}

export interface DashboardResponse {
  stats: {
    totals: {
      total_sms: number;
      processed_sms: number;
      rejected_sms: number;
      total_calls: number;
      answered_calls: number;
      completed_calls: number;
      failed_calls: number;
      queued_calls: number;
      total_duration: number;
      total_spending: number | string;
      wallet_balance: number | string;
    };
    daily_calls: Array<{ day: string; calls: number; answered: number }>;
    monthly_calls: Array<{ month: string; calls: number; answered: number }>;
    sms_activity: Array<{ day: string; commands: number }>;
    monthly_spending: Array<{ month: string; spending: number | string }>;
  };
  recent_calls: CallRow[];
  recent_sms: SmsRow[];
  wallet: Wallet;
  providers: {
    sms: ProviderStatus;
    tts: ProviderStatus;
    telephony: ProviderStatus;
  };
  scope: "own" | "all";
}

export interface SettingsResponse {
  settings: Record<string, string>;
  definitions: Record<string, { description: string; default: string }>;
  providers: {
    sms: ProviderStatus & {
      inbound_webhook: string;
      signature_verification: boolean;
    };
    tts: ProviderStatus & { runtime_provider: string; output_format: string };
    telephony: ProviderStatus & {
      from_number: string | null;
      status_webhook: string;
      rate_per_minute: number;
      currency: string;
      rate_configured: boolean;
    };
  };
  environment: {
    node_env: string;
    queue_driver: string;
    redis_configured: boolean;
    supabase_configured: boolean;
    public_api_url: string;
    web_app_url: string;
  };
}
