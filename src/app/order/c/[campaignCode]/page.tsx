import QrOrderClient from '@/components/QrOrderClient';
import { loadPublicQrCatalog } from '@/lib/qrCatalogServer';
import { resolvePublicPreviewOrigin } from '@/lib/qrPreviewOrigin';

export const dynamic = 'force-dynamic';

export default async function CampaignOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignCode: string }>;
  searchParams: Promise<{ previewAsOf?: string; adminPreview?: string }>;
}) {
  const [{ campaignCode }, sp] = await Promise.all([params, searchParams]);
  const decodedCampaign = decodeURIComponent(campaignCode);
  const [previewOrigin, initialCatalog] = await Promise.all([
    resolvePublicPreviewOrigin(),
    loadPublicQrCatalog(sp?.previewAsOf ?? null, { entryType: 'campaign', code: decodedCampaign }),
  ]);
  return (
    <QrOrderClient
      entryType="campaign"
      initialTableCode={null}
      initialCampaignCode={decodedCampaign}
      previewOrigin={previewOrigin}
      initialCatalog={initialCatalog}
      isAdminPreview={sp?.adminPreview === '1'}
    />
  );
}
