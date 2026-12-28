export type FingerprintCapture = { template: string; deviceName?: string };

declare global {
  interface Window {
    eClinicFingerprint?: {
      capture: () => Promise<string | FingerprintCapture>;
    };
  }
}

export async function captureFingerprintFromReader(): Promise<FingerprintCapture> {
  const bridge = window.eClinicFingerprint;
  if (!bridge || typeof bridge.capture !== "function") {
    throw new Error("fingerprint_reader_bridge_unavailable");
  }
  const result = await bridge.capture();
  const template = typeof result === "string" ? result.trim() : result.template.trim();
  if (!template || template.length > 20_000) throw new Error("fingerprint_capture_empty");
  return { template, ...(typeof result === "string" || !result.deviceName ? {} : { deviceName: result.deviceName }) };
}
