# bostad-sthlm

Skickar email när nya lägenheter som matchar dina kriterier dyker upp på [bostad.stockholm.se](https://bostad.stockholm.se).

## Kriterier

| Inställning | Värde |
|---|---|
| Bostadstyp | Vanlig hyresrätt |
| Område | Stockholm – Södermalm |
| Rum | 3–4 |
| Minsta yta | 70 kvm |

## Installation

```bash
npm install
brew install terminal-notifier
cp .env.example .env
```

Fyll i `.env` med dina uppgifter:

```env
GMAIL_USER=ditt.konto@gmail.com
GMAIL_APP_PASSWORD=xxxx xxxx xxxx xxxx
NOTIFY_EMAIL=din.email@gmail.com
```

> **Gmail App Password:** Skapa på [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords) — använd inte ditt vanliga Gmail-lösenord.

> **terminal-notifier** krävs för klickbara macOS-notiser. Utan det visas notiser ändå, men utan länk.

## Användning

**Kör en gång:**
```bash
node bostad-sthlm-checker.js
```

**Testläge** — hela Stockholm, skriver ut träffar i terminalen utan att skicka email:
```bash
node bostad-sthlm-checker.js --test
```

## Automatisk körning (cron)

Kör varje timme:

```bash
crontab -e
```

Lägg till med kommandot nedan (öppnar ingen editor):
```bash
(crontab -l; echo "0 * * * * cd /Users/tomeriksen/Documents/14-Utveckling/bostad-sthlm && /opt/homebrew/bin/node bostad-sthlm-checker.js >> /tmp/bostad.log 2>&1") | crontab -
```

Följ loggen:
```bash
tail -f /tmp/bostad.log
```

## Hur det fungerar

Skriptet hämtar alla annonser från `bostad.stockholm.se/AllaAnnonser/` (ett öppet JSON-API) och filtrerar dem lokalt. Sedda annons-ID:n sparas i `seen.json` så du bara får email för **nya** annonser.
