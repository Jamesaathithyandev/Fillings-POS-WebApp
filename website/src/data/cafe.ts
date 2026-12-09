export const SITE_URL = 'https://www.fillingscafe.in';

export const CAFE = {
  name: 'Fillings Cafe',
  legalName: 'Fillings Cafe',
  tagline: 'Coimbatore Cafe · Grills, Burgers, Pasta, Shakes & Fresh Juices',
  description:
    'Fillings Cafe in Cheran Ma Nagar, Coimbatore (near SITRA, Nehru Nagar & Coimbatore International Airport). Open 9 AM – 11 PM daily for Veg & Non-Veg grills, burgers, wraps, pasta, shakes & fresh juices.',
  address: {
    street: 'No 61/1, 61/2, Sesi Avenue West, Church Road, Cheran Ma Nagar',
    locality: 'Cheran Ma Nagar',
    city: 'Coimbatore',
    region: 'Tamil Nadu',
    postalCode: '641035',
    displayPostal: '641 035',
    country: 'IN',
    fullFormatted:
      'No 61/1, 61/2, Sesi Avenue West, Church Road, Cheran Ma Nagar, Coimbatore - 641 035',
  },
  landmarks: ['SITRA', 'Nehru Nagar', 'Coimbatore International Airport'],
  phoneRaw: '08220088119',
  phoneDisplay: '+91 82200 88119',
  phoneHref: 'tel:+918220088119',
  whatsappDigits: '918220088119',
  whatsappHref:
    'https://wa.me/918220088119?text=Hi%20Fillings%20Cafe%2C%20I%20would%20like%20to%20place%20an%20order.',
  hoursDisplay: '9:00 AM – 11:00 PM Daily',
  openingHoursSchema: 'Mo-Su 09:00-23:00',
  dietSummary: 'Veg & Non-Veg',
  deliveryRadiusKm: 3,
  priceRange: '₹₹',
  links: {
    googleMaps: 'https://share.google/1CAyrqlD1dfYKWsL2',
    instagram: 'https://www.instagram.com/fillingscafe/',
    zomato: 'http://zoma.to/r/23014688',
    swiggy: null as string | null,
  },
  amenities: [
    { label: 'Veg & Non-Veg Kitchen', detail: 'Separate options across grills, burgers, pasta & snacks' },
    { label: 'Indoor & Outdoor Seating', detail: 'Comfortable AC indoor tables and breezy outdoor seating' },
    { label: 'Free Wi-Fi & Power Sockets', detail: 'Work-friendly seating for laptops, study & airport wait times' },
    { label: 'Limited Parking Available', detail: 'Two-wheeler and limited car parking near Church Road' },
    { label: 'Takeaway Ready', detail: 'Quick freshly packed takeaway orders at the counter or ahead via WhatsApp' },
    { label: '3 km Direct Delivery', detail: 'Direct local delivery within 3 km around Cheran Ma Nagar, SITRA & Nehru Nagar' },
  ],
} as const;

export interface PlannedCategoryMeta {
  slug: string;
  title: string;
  shortDescription: string;
  seoTitle: string;
  seoDescription: string;
  aliases: string[];
  fallbackImage: string;
}

export const PLANNED_CATEGORIES: PlannedCategoryMeta[] = [
  {
    slug: 'bbq',
    title: 'BBQ & Grills',
    shortDescription: 'Smoky flame-grilled plates and skewers prepared fresh to order for dine-in and takeaway.',
    seoTitle: 'BBQ & Grills in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Order fresh Veg & Non-Veg BBQ & Grills at Fillings Cafe, Cheran Ma Nagar, Coimbatore near SITRA & Airport. Dine-in, takeaway, and 3 km delivery daily 9 AM–11 PM.',
    aliases: ['bbq', 'bbq & grills', 'bbq grills', 'grills'],
    fallbackImage: '/design/paneer-tikka-sandwich.webp',
  },
  {
    slug: 'burgers',
    title: 'Burgers',
    shortDescription: 'Stacked gourmet Veg and Non-Veg burgers served hot with crisp fries and house sauces.',
    seoTitle: 'Burgers in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Juicy Veg & Non-Veg burgers near SITRA, Nehru Nagar & Coimbatore Airport. Freshly grilled at Fillings Cafe from 9 AM to 11 PM daily.',
    aliases: ['burgers', 'burger'],
    fallbackImage: '/design/coffee-sandwich-combo.webp',
  },
  {
    slug: 'wraps-sandwiches',
    title: 'Wraps & Sandwiches',
    shortDescription: 'Toasted sourdough melts, grilled sandwiches, and packed wraps ideal for work lunches or quick bites.',
    seoTitle: 'Wraps & Sandwiches in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Grilled sandwiches and fresh wraps in Cheran Ma Nagar near SITRA & Coimbatore Airport. Available for dine-in, takeaway, Zomato & 3 km WhatsApp delivery.',
    aliases: ['wraps & sandwiches', 'wraps sandwiches', 'sandwiches', 'wraps'],
    fallbackImage: '/design/paneer-tikka-sandwich.webp',
  },
  {
    slug: 'fried-chicken-snacks',
    title: 'Fried Chicken & Snacks',
    shortDescription: 'Crispy golden fried chicken, seasoned fries, and cafe shareables made fresh per order.',
    seoTitle: 'Fried Chicken & Cafe Snacks in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Crispy fried chicken, peri-peri fries, and evening snacks near SITRA & Nehru Nagar, Coimbatore. Open till 11 PM daily at Fillings Cafe.',
    aliases: ['fried chicken & snacks', 'fried chicken', 'snacks', 'sides & fries', 'sides'],
    fallbackImage: '/design/peri-peri-fries.webp',
  },
  {
    slug: 'pasta-maggie',
    title: 'Pasta, Maggie & Omelettes',
    shortDescription: 'Comforting bowls of creamy pasta, loaded masala Maggie, and cooked-to-order omelettes.',
    seoTitle: 'Pasta, Maggie & Omelettes in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Hot pasta, masala Maggie & omelettes near SITRA, Nehru Nagar & Coimbatore International Airport. Great for late evening hangouts till 11 PM.',
    aliases: [
      'pasta, maggie & omelettes',
      'pasta maggie omelettes',
      'pasta & maggie',
      'pasta',
      'maggie',
      'omelettes',
      'pizza & warm plates',
    ],
    fallbackImage: '/design/margherita-pizza.webp',
  },
  {
    slug: 'shakes-mojitos',
    title: 'Shakes, Mojitos & Drinks',
    shortDescription: 'Thick signature milkshakes, sparkling coolers, mojitos, and iced cafe coffees.',
    seoTitle: 'Shakes, Mojitos & Cold Coffee in Coimbatore | Fillings Cafe',
    seoDescription:
      'Thick shakes, refreshing mojitos, and iced coffee at Fillings Cafe in Cheran Ma Nagar, near SITRA & Coimbatore Airport. Open 9 AM–11 PM.',
    aliases: [
      'shakes, mojitos & drinks',
      'shakes mojitos',
      'shakes',
      'mojitos',
      'drinks',
      'coffee & cold brews',
      'coffee',
      'beverages',
    ],
    fallbackImage: '/design/iced-vietnamese-coffee.webp',
  },
  {
    slug: 'fresh-juices',
    title: 'Fresh Juices',
    shortDescription: 'Cold seasonal fruit juices pressed fresh through the day for light refreshment.',
    seoTitle: 'Fresh Fruit Juices in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Freshly pressed juices near SITRA, Nehru Nagar & Coimbatore International Airport. Visit Fillings Cafe from 9 AM to 11 PM daily.',
    aliases: ['fresh juices', 'juices', 'fresh juice'],
    fallbackImage: '/design/strawberry-shake.webp',
  },
  {
    slug: 'desserts',
    title: 'Desserts',
    shortDescription: 'Rich brownies, sweet treats, and indulgent shakes to finish your meal or coffee break.',
    seoTitle: 'Desserts & Brownies in Cheran Ma Nagar, Coimbatore | Fillings Cafe',
    seoDescription:
      'Warm chocolate brownies & cafe desserts in Cheran Ma Nagar, Coimbatore near SITRA & Nehru Nagar till 11 PM daily.',
    aliases: ['desserts', 'desserts & shakes', 'dessert', 'sweet treats'],
    fallbackImage: '/design/chocolate-brownie.webp',
  },
];

export interface FaqItem {
  question: string;
  answer: string;
}

export const CAFE_FAQS: FaqItem[] = [
  {
    question: 'Where is Fillings Cafe located in Coimbatore?',
    answer:
      'We are located at No 61/1, 61/2, Sesi Avenue West, Church Road, Cheran Ma Nagar, Coimbatore - 641 035—conveniently close to SITRA, Nehru Nagar, and Coimbatore International Airport.',
  },
  {
    question: 'What are Fillings Cafe opening hours?',
    answer:
      'Fillings Cafe is open every day from 9:00 AM to 11:00 PM (Monday to Sunday), making us a reliable spot for morning coffee, afternoon work sessions, and late-evening food till 11 PM.',
  },
  {
    question: 'Do you serve both Veg and Non-Veg food?',
    answer:
      'Yes, our menu includes both Veg and Non-Veg options across BBQ & Grills, Burgers, Wraps & Sandwiches, Fried Chicken & Snacks, and Pasta, Maggie & Omelettes. Every dish on our website shows its dietary tag clearly.',
  },
  {
    question: 'Does Fillings Cafe have Wi-Fi, power sockets, and laptop-friendly seating?',
    answer:
      'Yes! Both free Wi-Fi and power sockets are available for guests working, studying, or waiting near Coimbatore International Airport, alongside comfortable indoor and outdoor seating.',
  },
  {
    question: 'Is parking available at the cafe?',
    answer:
      'Yes, parking is available at our Cheran Ma Nagar location, though space is limited—two-wheelers and compact cars fit easily, and you can always call 08220088119 ahead if arriving with a larger group.',
  },
  {
    question: 'How can I order delivery or takeaway from Fillings Cafe?',
    answer:
      'You can order directly via WhatsApp or Call at 08220088119 for takeaway pickup or local delivery within 3 km around Cheran Ma Nagar, SITRA, and Nehru Nagar, or order online through our Zomato listing. Swiggy is coming soon.',
  },
  {
    question: 'Do you handle group platters or event catering near SITRA and Nehru Nagar?',
    answer:
      'Yes, we prepare custom party platters, student/college event snacks, and office boxes. Submit our catering enquiry form with your guest count and date, or reach us directly on WhatsApp at 08220088119.',
  },
  {
    question: 'Are your website menu and prices updated regularly?',
    answer:
      'Yes—our website fetches active categories, item availability, and prices directly from our cafe database so what you browse online matches our cafe menu.',
  },
];
