import QrOrderClient from '@/components/QrOrderClient';
import { loadPublicQrCatalog } from '@/lib/qrCatalogServer';
import { resolvePublicPreviewOrigin } from '@/lib/qrPreviewOrigin';

export const dynamic = 'force-dynamic';

export default async function PublicOrderPage({
  searchParams,
}: {
  searchParams: Promise<{ previewAsOf?: string; adminPreview?: string; qr?: string }>;
}) {
  const sp = await searchParams;
  const generalCode = typeof sp?.qr === 'string' && sp.qr.trim() ? sp.qr.trim() : null;
  const [previewOrigin, initialCatalog] = await Promise.all([
    resolvePublicPreviewOrigin(),
    loadPublicQrCatalog(sp?.previewAsOf ?? null, { entryType: 'general', code: generalCode }),
  ]);
  const isAdminPreview =
    sp?.adminPreview === '1' || Boolean(sp?.previewAsOf && initialCatalog.previewAsOfIst);
  return (
    <QrOrderClient
      entryType="general"
      initialTableCode={null}
      initialCampaignCode={null}
      previewOrigin={previewOrigin}
      initialCatalog={initialCatalog}
      isAdminPreview={isAdminPreview}
    />
  );
}
