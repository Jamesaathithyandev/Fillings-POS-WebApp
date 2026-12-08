import type { APIRoute } from 'astro';
import { CAFE } from '../../data/cafe';
import { saveCateringInquiryToSupabase } from '../../lib/supabaseMenu';

function sanitizeString(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

export const POST: APIRoute = async ({ request }) => {
  try {
    const contentType = request.headers.get('content-type') || '';
    let body: Record<string, unknown> = {};

    if (contentType.includes('application/json')) {
      body = (await request.json()) as Record<string, unknown>;
    } else if (contentType.includes('form')) {
      const form = await request.formData();
      body = Object.fromEntries(form.entries());
    } else {
      return new Response(JSON.stringify({ ok: false, error: 'Unsupported submission format.' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Quiet honeypot trap for bots
    if (sanitizeString(body.companyWebsite, 60)) {
      return new Response(JSON.stringify({ ok: true, savedToDb: false }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const contactName = sanitizeString(body.contactName, 80);
    const phone = sanitizeString(body.phone, 24);
    const eventDate = sanitizeString(body.eventDate, 30);
    const eventType = sanitizeString(body.eventType, 50) || 'Group Gathering';
    const dietaryPreference = sanitizeString(body.dietaryPreference, 40) || 'Veg & Non-Veg Mix';
    const locationArea = sanitizeString(body.locationArea, 80) || 'Coimbatore';
    const notes = sanitizeString(body.notes, 600);
    const rawGuests = Number(body.guestCount);
    const guestCount =
      Number.isFinite(rawGuests) && rawGuests >= 1 && rawGuests <= 5000
        ? Math.round(rawGuests)
        : null;

    if (contactName.length < 2) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Please enter your name (at least 2 characters).' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const digits = phone.replace(/\D/g, '');
    if (digits.length < 10) {
      return new Response(
        JSON.stringify({ ok: false, error: 'Please enter a valid 10-digit phone or WhatsApp number.' }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }

    const id = `cat-${crypto.randomUUID().slice(0, 12)}`;
    const dbResult = await saveCateringInquiryToSupabase({
      id,
      contactName,
      phone,
      eventDate,
      guestCount,
      eventType,
      dietaryPreference,
      locationArea,
      notes,
    });

    const summaryLines = [
      `Hi Fillings Cafe! New Catering / Group Enquiry:`,
      `Name: ${contactName}`,
      `Phone: ${phone}`,
      eventDate ? `Date: ${eventDate}` : null,
      guestCount ? `Estimated Guests: ${guestCount}` : null,
      `Event Type: ${eventType}`,
      `Food Preference: ${dietaryPreference}`,
      `Area: ${locationArea}`,
      notes ? `Notes: ${notes}` : null,
    ].filter(Boolean);

    const whatsappUrl = `https://wa.me/${CAFE.whatsappDigits}?text=${encodeURIComponent(summaryLines.join('\n'))}`;

    return new Response(
      JSON.stringify({
        ok: true,
        id,
        savedToDb: dbResult.savedToDb,
        whatsappUrl,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  } catch {
    return new Response(
      JSON.stringify({
        ok: false,
        error: 'Could not process the enquiry right now. Please message 08220088119 on WhatsApp directly.',
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } },
    );
  }
};
