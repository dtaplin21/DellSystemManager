/**
 * Telemetry logging helper for debug/development purposes.
 * Local-only: never posts to a machine-local debug collector.
 * Only records telemetry if explicitly enabled via environment variable.
 */

const TELEMETRY_ENABLED = process.env.NEXT_PUBLIC_ENABLE_TELEMETRY === 'true';

interface TelemetryData {
  location: string;
  message: string;
  data?: any;
  timestamp?: number;
  sessionId?: string;
  runId?: string;
  hypothesisId?: string;
}

export interface ErrorContext {
  component: string;
  operation: string;
  metadata?: Record<string, any>;
}

/**
 * Log telemetry data (only if telemetry is enabled).
 * Does not send data to a remote or loopback debug ingest endpoint.
 */
export function logTelemetry(data: TelemetryData): void {
  if (!TELEMETRY_ENABLED) {
    return;
  }

  const telemetryData = {
    ...data,
    timestamp: data.timestamp || Date.now(),
  };

  if (typeof console !== 'undefined' && typeof console.debug === 'function') {
    console.debug('[telemetry]', telemetryData.location, telemetryData.message);
  }
}

/**
 * Capture an error to telemetry (only if telemetry is enabled)
 */
export function captureError(error: unknown, context: ErrorContext): void {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(error);

  const stack = error instanceof Error ? error.stack : undefined;

  logTelemetry({
    location: `${context.component}.${context.operation}`,
    message,
    data: {
      ...context.metadata,
      stack,
    },
  });
}
