// The app-owned session principal (sessions/sessions.ts). Identity is the immutable userId; the display name and the
// hub handle are looked up per request when needed, not carried here.
export interface AuthUser {
  userId: string;
  sessionId?: string;
}
