# Secure account and request API

This server supplies phone/password accounts, HttpOnly cookie sessions, request codes, referral tracking, dashboard data, schedules, activity history, and TextBelt SMS notifications to `732-867-6752`.

## Setup
1. Create a PostgreSQL database and run `schema.sql`.
2. Copy `.env.example` to `.env` and fill in the values.
3. Set `TEXTBELT_API_KEY=textbelt` for TextBelt’s hosted free tier, or use a paid TextBelt key for higher volume. Keep the key on the server only.
4. Run `npm install`, then `npm start`.
5. Serve the website and API from the same HTTPS domain in production.

Never put `JWT_SECRET`, database credentials, or TextBelt credentials into browser code.

## Large product catalog and images
The website includes 330 built-in choices and supports a live, cached product catalog through Channel3. Add `CHANNEL3_API_KEY` to retrieve structured product titles, brands, merchant/manufacturer images, and links. The server caches results in PostgreSQL and supports category search and pagination, allowing the catalog to grow well beyond 2,000 products without embedding thousands of images in the homepage.

Do not scrape or hotlink Google Images. Use a product-data provider or product images you are licensed to display. The built-in bottle illustrations remain as fallbacks when an image is unavailable.
