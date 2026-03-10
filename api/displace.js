// /api/displace.js
// Host Displacement Finder - finds hotels for homeowners during the tournament
// Step 1: Search Hotels4 (RapidAPI/Expedia) for real availability
// Step 2: Claude AI ranks and personalizes recommendations
// Step 3: Wrap results in Booking.com affiliate links

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (req.method === 'OPTIONS') { res.status(200).end(); return; }
    if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { budget, checkin, checkout, guests, preference } = req.body;

  try {
        // --- STEP 1: Get destination ID from Hotels4 ---
      const destRes = await fetch(
              'https://hotels4.p.rapidapi.com/locations/v3/search?q=Los+Angeles+CA&locale=en_US&langid=1033&siteid=300000001',
        {
                  headers: {
                              'X-RapidAPI-Key': process.env.RAPIDAPI_KEY,
                              'X-RapidAPI-Host': 'hotels4.p.rapidapi.com'
                  }
        }
            );

      const destData = await destRes.json();
        const destId = destData?.sr?.[0]?.gaiaId || 'CITY:la';

      // --- STEP 2: Search available hotels ---
      const searchRes = await fetch('https://hotels4.p.rapidapi.com/properties/v2/list', {
              method: 'POST',
              headers: {
                        'content-type': 'application/json',
                        'X-RapidAPI-Key': process.env.RAPIDAPI_KEY,
                        'X-RapidAPI-Host': 'hotels4.p.rapidapi.com'
              },
              body: JSON.stringify({
                        currency: 'USD',
                        eapid: 1,
                        locale: 'en_US',
                        siteId: 300000001,
                        destination: { regionId: destId },
                        checkInDate: { day: parseInt(checkin.split('-')[2]), month: parseInt(checkin.split('-')[1]), year: parseInt(checkin.split('-')[0]) },
                        checkOutDate: { day: parseInt(checkout.split('-')[2]), month: parseInt(checkout.split('-')[1]), year: parseInt(checkout.split('-')[0]) },
                        rooms: [{ adults: parseInt(guests) || 2 }],
                        resultsStartingIndex: 0,
                        resultsSize: 15,
                        sort: 'PRICE_LOW_TO_HIGH',
                        filters: { price: { max: parseInt(budget), min: 30 } }
              })
      });

      const hotelData = await searchRes.json();
        const rawHotels = hotelData?.data?.propertySearch?.properties || [];

      if (rawHotels.length === 0) {
              return res.status(200).json({ hotels: [], message: 'No hotels found in budget' });
      }

      const hotelsForClaude = rawHotels.slice(0, 10).map(h => ({
              name: h.name,
              price: h.price?.lead?.amount || 0,
              rating: h.reviews?.score || 0,
              neighborhood: h.neighborhood?.name || 'Los Angeles',
              id: h.id
      }));

      // --- STEP 3: Claude AI ranks and personalizes ---
      const claudeRes = await fetch('https://api.anthropic.com/v1/messages', {
              method: 'POST',
              headers: {
                        'content-type': 'application/json',
                        'x-api-key': process.env.ANTHROPIC_API_KEY,
                        'anthropic-version': '2023-06-01'
              },
              body: JSON.stringify({
                        model: 'claude-haiku-4-5-20251001',
                        max_tokens: 1000,
                        messages: [{
                                    role: 'user',
                                    content: `You are helping a homeowner find a place to stay for up to 38 nights while their property earns Airbnb income during the FIFA World Cup. Budget: $${budget}/night. Guests: ${guests || 2}. Preference: ${preference || 'comfort and value'}. Hotels: ${JSON.stringify(hotelsForClaude, null, 2)}. Pick the best 3 for this homeowner. Return ONLY valid JSON array, no markdown: [{"rank":1,"name":"...","price":89,"rating":8.2,"neighborhood":"West LA","reason":"Best value for a 5-week stay.","tip":"Ask about extended stay rate.","id":"..."}]`
                        }]
              })
      });

      const claudeData = await claudeRes.json();
        const claudeText = claudeData.content?.[0]?.text || '[]';
        let ranked = [];
        try { ranked = JSON.parse(claudeText.replace(/```json|```/g, '').trim()); }
        catch { ranked = hotelsForClaude.slice(0, 3).map((h, i) => ({ ...h, rank: i+1, reason: 'Good value option.', tip: '' })); }

      // --- STEP 4: Add Booking.com affiliate links ---
      const AID = process.env.BOOKING_AFFILIATE_ID || 'PENDING';
        const nights = Math.round((new Date(checkout) - new Date(checkin)) / 86400000);

      const results = ranked.map(h => ({
              ...h,
              bookingUrl: `https://www.booking.com/search.html?ss=${encodeURIComponent(h.name + ' Los Angeles')}&checkin=${checkin}&checkout=${checkout}&group_adults=${guests || 2}&aid=${AID}`,
              nights
      }));

      return res.status(200).json({ hotels: results, nights });

  } catch (err) {
        return res.status(500).json({ error: 'Search failed', detail: err.message });
  }
}
