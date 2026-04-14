require('dotenv').config();
const https = require('https');
const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function notify(title, message, url) {
  try {
    execSync(`osascript -e 'display notification "${message}" with title "${title}"'`);
    if (url) execSync(`open "${url}"`);
  } catch {
    // Ignorera om notiser inte är tillgängliga (t.ex. i vissa cron-miljöer)
  }
}

const SEEN_FILE = path.join(__dirname, 'seen.json');
const API_URL = 'https://bostad.stockholm.se/AllaAnnonser/';
const BASE_URL = 'https://bostad.stockholm.se';

const TEST_MODE = process.argv.includes('--test');

// Filter criteria matching the search URL
const CRITERIA = {
  minYta: 70,
  minAntalRum: 3,
  maxAntalRum: 4,
  vanlig: true,
  omrade: TEST_MODE ? null : 'Stadsdel-92', // null = hela Stockholm
};

function fetchListings() {
  return new Promise((resolve, reject) => {
    https.get(API_URL, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(new Error('Failed to parse API response: ' + e.message));
        }
      });
    }).on('error', reject);
  });
}

function matchesCriteria(apt) {
  if (CRITERIA.vanlig && !apt.Vanlig) return false;

  // For single-unit listings use direct fields; for multi-unit use range fields
  const yta = apt.Yta ?? apt.HögstaYtan;
  const minRum = apt.AntalRum ?? apt.LägstaAntalRum;
  const maxRum = apt.AntalRum ?? apt.HögstaAntalRum;

  if (yta != null && yta < CRITERIA.minYta) return false;
  if (minRum != null && minRum > CRITERIA.maxAntalRum) return false;
  if (maxRum != null && maxRum < CRITERIA.minAntalRum) return false;

  // Area filter: skip if test mode (null = hela Stockholm)
  if (CRITERIA.omrade !== null) {
    const inArea = apt.Omraden && apt.Omraden.some(o => {
      const prefix = ['Kommun', 'Område', 'Stadsdel'][o.Platstyp] || '';
      return `${prefix}-${o.Id}` === CRITERIA.omrade;
    });
    if (!inArea) return false;
  }

  return true;
}

function loadSeen() {
  if (!fs.existsSync(SEEN_FILE)) return new Set();
  try {
    const data = JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8'));
    return new Set(data);
  } catch {
    return new Set();
  }
}

function saveSeen(seen) {
  fs.writeFileSync(SEEN_FILE, JSON.stringify([...seen]), 'utf8');
}

function formatListing(apt) {
  const rum = apt.AntalRum ?? `${apt.LägstaAntalRum}–${apt.HögstaAntalRum}`;
  const yta = apt.Yta ?? `${apt.LägstaYtan}–${apt.HögstaYtan}`;
  const hyra = apt.Hyra ?? `${apt.LägstaHyran}–${apt.HögstaHyran}`;
  return [
    `📍 ${apt.Gatuadress}, ${apt.Stadsdel}`,
    `🛏 ${rum} rum  |  📐 ${yta} kvm  |  💰 ${hyra ? hyra + ' kr/mån' : 'okänd hyra'}`,
    `📅 Annonserad: ${apt.AnnonseradFran}  |  Sista dag: ${apt.AnnonseradTill}`,
    `🔗 ${BASE_URL}${apt.Url}`,
  ].join('\n');
}

async function sendEmail(newListings) {
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.GMAIL_USER,
      pass: process.env.GMAIL_APP_PASSWORD,
    },
  });

  const count = newListings.length;
  const subject = `🏠 ${count} ny${count > 1 ? 'a' : ''} lägenhet${count > 1 ? 'er' : ''} på Södermalm`;

  const textBody = newListings.map(formatListing).join('\n\n---\n\n');
  const htmlBody = newListings.map(apt => {
    const rum = apt.AntalRum ?? `${apt.LägstaAntalRum}–${apt.HögstaAntalRum}`;
    const yta = apt.Yta ?? `${apt.LägstaYtan}–${apt.HögstaYtan}`;
    const hyra = apt.Hyra ?? `${apt.LägstaHyran}–${apt.HögstaHyran}`;
    return `
      <div style="border:1px solid #ddd;border-radius:8px;padding:16px;margin-bottom:16px;font-family:sans-serif;">
        <h2 style="margin:0 0 8px">${apt.Gatuadress}</h2>
        <p style="margin:4px 0;color:#555">${apt.Stadsdel}, ${apt.Kommun}</p>
        <p style="margin:4px 0"><strong>${rum} rum</strong> &bull; <strong>${yta} kvm</strong> &bull; <strong>${hyra ? hyra + ' kr/mån' : 'okänd hyra'}</strong></p>
        ${apt.Balkong ? '<p style="margin:4px 0">✅ Balkong</p>' : ''}
        ${apt.Hiss ? '<p style="margin:4px 0">✅ Hiss</p>' : ''}
        <p style="margin:4px 0;font-size:0.85em;color:#888">Annonserad: ${apt.AnnonseradFran} &bull; Sista dag: ${apt.AnnonseradTill}</p>
        <a href="${BASE_URL}${apt.Url}" style="display:inline-block;margin-top:8px;padding:8px 16px;background:#0066cc;color:white;text-decoration:none;border-radius:4px;">Visa annons</a>
      </div>`;
  }).join('');

  await transporter.sendMail({
    from: `Bostad Stockholm <${process.env.GMAIL_USER}>`,
    to: process.env.NOTIFY_EMAIL,
    subject,
    text: textBody,
    html: `<h1>Nya lägenheter på Södermalm</h1><p>Södermalm, 3–4 rum, min 70 kvm, vanlig hyresrätt</p>${htmlBody}`,
  });

  console.log(`[${new Date().toISOString()}] Email skickat: ${count} ny${count > 1 ? 'a' : ''} annons${count > 1 ? 'er' : ''}`);
}

async function run() {
  if (TEST_MODE) {
    console.log('--- TESTLÄGE: hela Stockholm, inget email skickas ---');
  }
  console.log(`[${new Date().toISOString()}] Kontrollerar nya lägenheter...`);

  const listings = await fetchListings();
  const matching = listings.filter(matchesCriteria);

  console.log(`[${new Date().toISOString()}] ${matching.length} av ${listings.length} annonser matchar kriterierna`);

  if (TEST_MODE) {
    matching.forEach(apt => console.log('\n' + formatListing(apt)));
    return;
  }

  const seen = loadSeen();
  const newListings = matching.filter(apt => !seen.has(apt.AnnonsId));

  if (newListings.length === 0) {
    console.log(`[${new Date().toISOString()}] Inga nya annonser`);
    return;
  }

  console.log(`[${new Date().toISOString()}] ${newListings.length} nya annonser – skickar email`);
  const firstUrl = `${BASE_URL}${newListings[0].Url}`;
  notify('Bostad Stockholm', `${newListings.length} ny${newListings.length > 1 ? 'a' : ''} lägenhet${newListings.length > 1 ? 'er' : ''} på Södermalm`, firstUrl);
  await sendEmail(newListings);

  newListings.forEach(apt => seen.add(apt.AnnonsId));
  saveSeen(seen);
}

run().catch(err => {
  console.error(`[${new Date().toISOString()}] FEL:`, err.message);
  process.exit(1);
});
