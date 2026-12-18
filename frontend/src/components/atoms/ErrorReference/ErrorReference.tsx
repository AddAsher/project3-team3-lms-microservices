export interface ErrorReferenceProps {
  /** The failed request's traceId (ApiError.traceId). Renders nothing when absent. */
  traceId?: string;
}

/**
 * Small grey "Reference: …" line shown under an error Alert. The value is the backend's
 * X-Correlation-Id, so a failed request can be found in the backend log.
 */
export const ErrorReference = ({ traceId }: ErrorReferenceProps) =>
  traceId ? (
    <p className="mt-1 text-xs text-gray-500">
      Reference: <span className="font-mono break-all">{traceId}</span>
    </p>
  ) : null;
