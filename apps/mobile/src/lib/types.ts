export interface MeResponse {
  profile: { id: string; email: string | null; full_name: string | null; role: "admin" | "operator" } | null;
  wallet: { balance: number | string; currency: string };
  role: "admin" | "operator";
}

export interface CallRow {
  id: string;
  recipient_number: string;
  message: string;
  language: "bn" | "en";
  status: string;
  requested_via: string;
  actual_cost: string | number | null;
  estimated_cost: string | number | null;
  created_at: string;
  conversation_mode?: string;
  call_logs?: Array<{ duration_seconds: number | null; actual_cost: number | string | null }>;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface DashboardResponse {
  stats: {
    totals: {
      total_calls: number;
      answered_calls: number;
      completed_calls: number;
      failed_calls: number;
      total_duration: number;
      total_spending: number | string;
      wallet_balance: number | string;
    };
    daily_calls: Array<{ day: string; calls: number; answered: number }>;
  };
  recent_calls: CallRow[];
  wallet: { balance: number | string; currency: string };
}

export interface LiveCall {
  id: string;
  recipient_number: string;
  status: string;
  created_at: string;
  conversation_mode: string;
}
