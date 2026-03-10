// /api/property.js
// LA County GIS property lookup - returns real bedroom/bath/sqft data
// No API key required. Public LA County Assessor endpoint.
// Only called for LA County ZIPs from the 'By Address' calculator tab.

export default async function handler(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');

  if (req.method === 'OPTIONS') { res.status(200).end(); return; }

  const { address, zip } = req.query;

  if (!address || !zip) {
        return res.status(400).json({ error: 'address and zip are required' });
  }

  // Use first 3 words for fuzzy LIKE search (handles unit numbers, apt designations)
  const searchTerms = address.toUpperCase().trim().split(' ').slice(0, 3).join(' ');

  try {
        const params = new URLSearchParams({
                where: `SitusZIP='${zip}' AND SitusFullAddress LIKE '%${searchTerms}%'`,
                outFields: [
                          'AIN','SitusFullAddress','SitusCity','SitusZIP',
                          'Bedrooms1','Bathrooms1','SQFTmain1','YearBuilt1',
                          'Roll_LandValue','Roll_ImpValue','Roll_HomeOwnersExemp'
                        ].join(','),
                returnGeometry: false,
                resultRecordCount: 1,
                f: 'json'
        });

      const GIS = 'https://assessormap.lacounty.gov'
          + '/arcgis/rest/services'
          + '/LACounty_Cache/LACountyParcel/MapServer/0/query';

      const gisRes = await fetch(`${GIS}?${params}`);
        if (!gisRes.ok) throw new Error(`GIS returned ${gisRes.status}`);

      const data = await gisRes.json();
        const features = data.features || [];

      if (features.length === 0) {
              return res.status(404).json({ error: 'Property not found in assessor records' });
      }

      const a = features[0].attributes;
        const assessed = (a.Roll_LandValue || 0) + (a.Roll_ImpValue || 0);

      return res.status(200).json({
              address:       a.SitusFullAddress,
              city:          a.SitusCity,
              zip:           a.SitusZIP,
              beds:          a.Bedrooms1 || null,
              baths:         a.Bathrooms1 || null,
              sqft:          a.SQFTmain1 || null,
              yearBuilt:     a.YearBuilt1 || null,
              assessedValue: assessed,
              ownerOccupied: a.Roll_HomeOwnersExemp === 7000,
              ain:           a.AIN,
      });

  } catch (err) {
        return res.status(500).json({ error: 'Lookup failed', detail: err.message });
  }
}

// Test URL after deploy:
// https://YOUR-PROJECT.vercel.app/api/property?address=711+Daniel+Freeman+Circle&zip=90301
// Expected response: {beds:4, baths:4, sqft:2355, assessedValue:1037330, ownerOccupied:true}
