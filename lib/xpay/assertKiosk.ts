import { DEVICE_SECRET_HEADER, verifyDeviceSecret } from "../server/deviceSecret";
import { getKioskDeviceBinding } from "../server/kioskDeviceBindings";
import { resolvePublicMenuRestaurantIdFromRequestUrl } from "../server/publicMenuRestaurantResolve";
import { isRequirePrepaidOrderEnabled } from "../server/restaurantXpay";
import { checkRateLimit } from "../server/rateLimit";
import { resolvePosTrustFromPayload } from "../pos/resolvePosTrustFromPayload";
import { sanitizePosPayloadForServer } from "../pos/forwardPos";

export type AssertKioskPosOptions = {
  /**
   * Veřejný web (nepárovaný prohlížeč): když klasický device trust selže,
   * povol provozovnu z public menu kontextu — jen pokud je tam zapnutá platba předem.
   */
  allowPublicPrepaidRestaurant?: boolean;
};

export async function assertKioskPosRequest(
  req: Request,
  body: unknown,
  opts?: AssertKioskPosOptions,
): Promise<
  | { ok: true; restaurantId: string; deviceId: string; sanitized: Record<string, unknown> }
  | { ok: false; status: number; error: string }
> {
  const sanitizedRaw = sanitizePosPayloadForServer(body);
  if (!sanitizedRaw || typeof sanitizedRaw !== "object" || Array.isArray(sanitizedRaw)) {
    return { ok: false, status: 400, error: "Invalid payload" };
  }
  const sanitized = sanitizedRaw as Record<string, unknown>;
  const deviceId = typeof sanitized.deviceId === "string" ? sanitized.deviceId.trim() : "";
  if (!deviceId) return { ok: false, status: 400, error: "Missing deviceId" };

  const rl = checkRateLimit(`xpay:${deviceId}`, 40, 60 * 1000);
  if (!rl.ok) {
    return { ok: false, status: 429, error: "Too many requests" };
  }

  const binding = await getKioskDeviceBinding(deviceId);
  if (binding && !verifyDeviceSecret(req.headers.get(DEVICE_SECRET_HEADER), binding.deviceSecret)) {
    return { ok: false, status: 403, error: "Invalid device credentials" };
  }

  const posTrust = await resolvePosTrustFromPayload(sanitized);
  if (posTrust.ok) {
    return {
      ok: true,
      restaurantId: posTrust.restaurantId,
      deviceId,
      sanitized: { ...sanitized, restaurantId: posTrust.restaurantId },
    };
  }

  if (opts?.allowPublicPrepaidRestaurant) {
    const publicRid = (await resolvePublicMenuRestaurantIdFromRequestUrl(req))?.trim() || "";
    if (publicRid && (await isRequirePrepaidOrderEnabled(publicRid))) {
      const clientRid = typeof sanitized.restaurantId === "string" ? sanitized.restaurantId.trim() : "";
      if (clientRid && clientRid !== publicRid) {
        return { ok: false, status: 403, error: "Restaurant mismatch" };
      }
      return {
        ok: true,
        restaurantId: publicRid,
        deviceId,
        sanitized: { ...sanitized, restaurantId: publicRid },
      };
    }
  }

  return { ok: false, status: posTrust.status, error: posTrust.error };
}
