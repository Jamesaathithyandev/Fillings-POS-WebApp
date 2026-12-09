import { networkInterfaces } from 'node:os';
import { headers } from 'next/headers';
import { getPostgresPool } from '@/backend/database';
import { isLocalOrExampleHost } from '@/backend/modules/qrManagement/logic';
import { getQrOrderingSettings } from '@/backend/modules/qrManagement/service';

export function getLocalLanIp(): string | null {
  const nets = networkInterfaces();
  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    if (/loopback|vethernet|wsl|docker/i.test(name)) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal && !addr.address.startsWith('169.254.')) {
        return addr.address;
      }
    }
  }
  return null;
}

export async function resolvePublicPreviewOrigin(): Promise<string> {
  try {
    const pool = getPostgresPool();
    if (pool) {
      const { settings } = await getQrOrderingSettings(pool);
      if (settings.publicBaseUrl.trim()) {
        return settings.publicBaseUrl.trim().replace(/\/+$/, '');
      }
    }
  } catch {
    // Fallback cleanly to request/LAN origin
  }

  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? '';
  const hostname = host.split(',')[0].trim().toLowerCase().split(':')[0];
  const proto = h.get('x-forwarded-proto') ?? 'http';

  if (hostname === 'pos.fillingscafe.in' || hostname === 'order.fillingscafe.in') {
    return 'https://order.fillingscafe.in';
  }

  if (host && !/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)) {
    return `${proto}://${host}`;
  }

  const lanIp = getLocalLanIp() ?? '192.168.1.4';
  const port = host.includes(':') ? host.split(':')[1] : process.env.PORT || '4177';
  return `http://${lanIp}:${port}`;
}

export async function resolvePublicQrOriginStatus(): Promise<{
  origin: string;
  isPermanentConfirmed: boolean;
}> {
  const origin = await resolvePublicPreviewOrigin();
  try {
    const pool = getPostgresPool();
    if (pool) {
      const { settings } = await getQrOrderingSettings(pool);
      const isPermanent =
        Boolean(settings.publicUrlConfirmed) &&
        Boolean(settings.publicBaseUrl.trim()) &&
        !isLocalOrExampleHost(settings.publicBaseUrl);
      return { origin, isPermanentConfirmed: isPermanent };
    }
  } catch {
    // Fallback
  }
  return { origin, isPermanentConfirmed: false };
}
