import { CAFE, SITE_URL, type FaqItem } from '../data/cafe';

export interface PublicMenuCategory {
  id: string;
  name: string;
  slug: string;
  subtitle: string;
  sortOrder: number;
  fallbackImage: string;
  seoTitle: string;
  seoDescription: string;
  shortDescription: string;
  itemCount: number;
}

export interface PublicMenuSize {
  id: string;
  label: string;
  pricePaise: number;
}

export interface PublicMenuAddon {
  id: string;
  name: string;
  pricePaise: number;
}

export interface PublicMenuItem {
  id: string;
  categoryId: string;
  categoryName: string;
  categorySlug: string;
  name: string;
  description: string;
  itemType: 'standard' | 'combo';
  pricePaise: number;
  regularPricePaise: number | null;
  dietary: 'veg' | 'egg' | 'non_veg';
  allergens: string[];
  photoUrl: string;
  isAvailable: boolean;
  unavailableReason: string | null;
  isNew: boolean;
  isSpecial: boolean;
  isRecommended: boolean;
  sizes: PublicMenuSize[];
  addons: PublicMenuAddon[];
}

export interface PublicMenuOffer {
  id: string;
  headline: string;
  description: string;
  termsText: string;
  photoUrl: string;
  discountType: 'fixed_price' | 'percent' | 'flat';
  discountValue: number;
  regularPricePaise: number | null;
  dealPricePaise: number | null;
  savingsPaise: number | null;
  isAvailable: boolean;
  isPinned: boolean;
  targetItemNames: string[];
}

export interface PublicFestivalBanner {
  id: string;
  title: string;
  headline: string;
  subtitle: string;
  terms: string;
  photoUrl: string;
}

export interface PublicDailyPick {
  id: string;
  name: string;
  description: string;
  sellingPricePaise: number;
  terms: string;
}

export interface StorefrontCatalog {
  status: 'live' | 'unconfigured' | 'error';
  notice: string | null;
  isDemoData: boolean;
  generatedAt: string;
  categories: PublicMenuCategory[];
  items: PublicMenuItem[];
  offers: PublicMenuOffer[];
  festival: PublicFestivalBanner | null;
  dailyPicks: PublicDailyPick[];
}

export function formatRupeesFromPaise(paise: number): string {
  const rupees = paise / 100;
  return Number.isInteger(rupees) ? `₹${rupees}` : `₹${rupees.toFixed(2)}`;
}

export function formatRupeeDecimal(paise: number): string {
  return (paise / 100).toFixed(2);
}

export function absoluteUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return normalized === '/' ? SITE_URL : `${SITE_URL}${normalized.replace(/\/+$/, '')}`;
}

export function buildCafeEntitySchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'CafeOrCoffeeShop',
    '@id': `${SITE_URL}/#cafe`,
    name: CAFE.name,
    url: SITE_URL,
    description: CAFE.description,
    telephone: CAFE.phoneDisplay,
    priceRange: CAFE.priceRange,
    servesCuisine: ['Cafe', 'BBQ & Grills', 'Burgers', 'Sandwiches', 'Pasta', 'Shakes', 'Fresh Juices'],
    image: [
      `${SITE_URL}/design/coffee-sandwich-combo.png`,
      `${SITE_URL}/design/paneer-tikka-sandwich.webp`,
      `${SITE_URL}/design/iced-vietnamese-coffee.webp`,
    ],
    logo: `${SITE_URL}/design/qr/07-Seal.svg`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: CAFE.address.street,
      addressLocality: CAFE.address.city,
      addressRegion: CAFE.address.region,
      postalCode: CAFE.address.postalCode,
      addressCountry: CAFE.address.country,
    },
    areaServed: [
      { '@type': 'Place', name: 'Cheran Ma Nagar, Coimbatore' },
      { '@type': 'Place', name: 'SITRA, Coimbatore' },
      { '@type': 'Place', name: 'Nehru Nagar, Coimbatore' },
      { '@type': 'Place', name: 'Coimbatore International Airport Area' },
    ],
    hasMap: CAFE.links.googleMaps,
    openingHoursSpecification: [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: [
          'Monday',
          'Tuesday',
          'Wednesday',
          'Thursday',
          'Friday',
          'Saturday',
          'Sunday',
        ],
        opens: '09:00',
        closes: '23:00',
      },
    ],
    amenityFeature: [
      { '@type': 'LocationFeatureSpecification', name: 'Free Wi-Fi', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Power Sockets for Laptops', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Indoor Seating', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Outdoor Seating', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Takeaway Available', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Parking (Limited)', value: true },
    ],
    hasMenu: `${SITE_URL}/menu`,
    sameAs: [CAFE.links.googleMaps, CAFE.links.instagram, CAFE.links.zomato],
    potentialAction: {
      '@type': 'OrderAction',
      target: [
        {
          '@type': 'EntryPoint',
          urlTemplate: `${SITE_URL}/order`,
          actionPlatform: ['http://schema.org/DesktopWebPlatform', 'http://schema.org/MobileWebPlatform'],
        },
        {
          '@type': 'EntryPoint',
          urlTemplate: CAFE.links.zomato,
        },
      ],
      deliveryMethod: [
        'http://purl.org/goodrelations/v1#DeliveryModePickUp',
        'http://purl.org/goodrelations/v1#DeliveryModeOwnFleet',
      ],
    },
  };
}

export function buildWebSiteSchema() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': `${SITE_URL}/#website`,
    url: SITE_URL,
    name: CAFE.name,
    publisher: { '@id': `${SITE_URL}/#cafe` },
    inLanguage: 'en-IN',
  };
}

export function buildBreadcrumbSchema(crumbs: Array<{ name: string; path?: string; href?: string }>) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: crumbs.map((c, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: c.name,
      item: absoluteUrl(c.path ?? c.href ?? '/'),
    })),
  };
}

function menuItemToSchema(item: PublicMenuItem) {
  return {
    '@type': 'MenuItem',
    name: item.name,
    description: item.description || `${item.name} served fresh at Fillings Cafe, Cheran Ma Nagar, Coimbatore.`,
    image: absoluteUrl(item.photoUrl),
    ...(item.dietary === 'veg' ? { suitableForDiet: 'https://schema.org/VegetarianDiet' } : {}),
    offers: {
      '@type': 'Offer',
      price: formatRupeeDecimal(item.pricePaise),
      priceCurrency: 'INR',
      availability: item.isAvailable ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
    },
  };
}

export function buildFullMenuSchema(categories: PublicMenuCategory[], items: PublicMenuItem[]) {
  const byCat = new Map<string, PublicMenuItem[]>();
  for (const it of items) {
    const arr = byCat.get(it.categoryId) ?? [];
    arr.push(it);
    byCat.set(it.categoryId, arr);
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'Menu',
    name: 'Fillings Cafe Coimbatore Menu',
    url: `${SITE_URL}/menu`,
    mainEntityOfPage: `${SITE_URL}/menu`,
    hasMenuSection: categories
      .filter((c) => (byCat.get(c.id)?.length ?? 0) > 0)
      .map((c) => ({
        '@type': 'MenuSection',
        name: c.name,
        description: c.subtitle || c.shortDescription,
        url: `${SITE_URL}/menu/${c.slug}`,
        hasMenuItem: (byCat.get(c.id) ?? []).map(menuItemToSchema),
      })),
  };
}

export function buildCategorySectionSchema(category: PublicMenuCategory, items: PublicMenuItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Menu',
    name: `${category.name} — Fillings Cafe Menu`,
    url: `${SITE_URL}/menu/${category.slug}`,
    hasMenuSection: {
      '@type': 'MenuSection',
      name: category.name,
      description: category.seoDescription,
      hasMenuItem: items.map(menuItemToSchema),
    },
  };
}

export function buildFaqSchema(faqs: FaqItem[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer,
      },
    })),
  };
}
