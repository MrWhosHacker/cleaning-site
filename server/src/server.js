import 'dotenv/config';
import express from 'express';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import argon2 from 'argon2';
import pg from 'pg';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const { Pool } = pg;
const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: false } : false });
const PORT = Number(process.env.PORT || 3000);
const JWT_SECRET = process.env.JWT_SECRET;
const OWNER_PHONE = process.env.OWNER_PHONE_E164 || '+17328676752';
if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('JWT_SECRET must contain at least 32 random characters.');

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '300kb' }));
app.use(cookieParser());
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: true, legacyHeaders: false }));
app.use('/api/requests', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false }));

const __dirname = path.dirname(fileURLToPath(import.meta.url));
app.use(express.static(path.resolve(__dirname, '../..')));

function normalizePhone(value = '') {
  const digits = String(value).replace(/\D/g, '');
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  throw new Error('Enter a valid US phone number.');
}
function validPassword(value = '') { return value.length >= 8 && /[A-Z]/.test(value) && /[a-z]/.test(value) && /\d/.test(value); }
function createCode(prefix) { return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`; }
function setSession(res, user) {
  const token = jwt.sign({ sub: user.id, phone: user.phone_e164 }, JWT_SECRET, { expiresIn: '7d', issuer: 'machado-cleaning' });
  res.cookie('mcs_session', token, { httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'strict', maxAge: 7 * 86400000, path: '/' });
}
function requireAuth(req, res, next) {
  try { req.user = jwt.verify(req.cookies.mcs_session, JWT_SECRET, { issuer: 'machado-cleaning' }); next(); }
  catch { res.status(401).json({ error: 'Please sign in to continue.' }); }
}
async function sendOwnerSMS(message) {
  const key = process.env.TEXTBELT_API_KEY || 'textbelt';
  const body = new URLSearchParams({ phone: OWNER_PHONE, message: String(message).slice(0, 1200), key });
  const response = await fetch('https://textbelt.com/text', { method:'POST', headers:{'content-type':'application/x-www-form-urlencoded'}, body });
  const data = await response.json();
  if (!response.ok || !data.success) { console.error('TextBelt SMS failed:', data.error || response.status); return false; }
  console.log('TextBelt SMS sent:', data.textId, 'quota remaining:', data.quotaRemaining);
  return true;
}

app.post('/api/auth/signup', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const password = String(req.body.password || '');
    const avatar = ['leaf','dog','cat','home','game','lawn'].includes(req.body.avatar) ? req.body.avatar : 'leaf';
    if (!validPassword(password)) return res.status(400).json({ error: 'Password needs 8+ characters, uppercase, lowercase, and a number.' });
    const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 3, parallelism: 1 });
    const referralCode = createCode('MCS');
    const result = await pool.query('INSERT INTO users(phone_e164,password_hash,avatar,referral_code) VALUES($1,$2,$3,$4) RETURNING id,phone_e164,avatar,referral_code', [phone, hash, avatar, referralCode]);
    setSession(res, result.rows[0]);
    // The hosted free TextBelt key permits one SMS per day, so account creation is
    // saved in the database without consuming the call-request notification.
    res.status(201).json({ user: result.rows[0], ownerNotified:false });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'An account already exists for this phone number.' });
    res.status(400).json({ error: error.message || 'Unable to create account.' });
  }
});

app.post('/api/auth/signin', async (req, res) => {
  try {
    const phone = normalizePhone(req.body.phone);
    const result = await pool.query('SELECT * FROM users WHERE phone_e164=$1', [phone]);
    const user = result.rows[0];
    if (!user || !(await argon2.verify(user.password_hash, String(req.body.password || '')))) return res.status(401).json({ error: 'Incorrect phone number or password.' });
    await pool.query('UPDATE users SET last_login_at=now() WHERE id=$1', [user.id]);
    setSession(res, user);
    res.json({ user: { id: user.id, phone_e164: user.phone_e164, avatar: user.avatar, referral_code: user.referral_code } });
  } catch (error) { res.status(400).json({ error: error.message || 'Unable to sign in.' }); }
});
app.post('/api/auth/signout', (_req, res) => { res.clearCookie('mcs_session', { path: '/' }); res.status(204).end(); });
app.get('/api/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query('SELECT id,phone_e164,avatar,referral_code,created_at FROM users WHERE id=$1', [req.user.sub]);
  res.json({ user: rows[0] });
});

const PRODUCT_QUERIES = {
  'Kitchen Degreasers':'kitchen degreaser cleaning products','Kitchen All-Purpose':'kitchen all purpose cleaners','Dish & Sink Care':'dish soap sink cleaners','Dishwasher Care':'dishwasher detergents cleaners','Oven & Cooktop':'oven cooktop cleaners','Refrigerator & Freezer':'refrigerator freezer cleaners','Microwave Care':'microwave cleaning products','Garbage Disposal':'garbage disposal cleaners','Cabinets & Pantry':'kitchen cabinet cleaners','Countertops':'countertop cleaning products','Stainless Steel & Metal':'stainless steel appliance cleaners','Glass & Mirrors':'glass mirror cleaning products','Window Tracks & Screens':'window track screen cleaners','Disinfectants':'household disinfectant products','Bathroom Cleaners':'bathroom cleaning products','Toilet Cleaners':'toilet bowl cleaners','Mold, Mildew & Grout':'mold mildew grout cleaners','Hard Floors':'hard floor cleaners','Hardwood Floors':'hardwood floor cleaners','Tile, Stone & Grout':'tile stone grout cleaners','Carpet & Rugs':'carpet rug cleaning products','Upholstery & Fabric':'upholstery fabric cleaners','Pet Stain & Odor':'pet stain odor removers','Dusting & Furniture':'furniture polish dusting products','Laundry & Linens':'laundry detergents stain removers','Bleach & Whiteners':'bleach laundry whiteners','Odor Control & Air':'odor eliminators air fresheners','All-Purpose Cleaners':'all purpose household cleaners','Walls, Doors & Trim':'wall door trim cleaners','Baseboards':'baseboard cleaning products','Leather Care':'leather cleaners conditioners','Mattress Care':'mattress cleaners odor removers','Blinds & Curtains':'blind curtain cleaning products','Ceiling Fans & Fixtures':'ceiling fan light fixture cleaning tools','Garage & Concrete':'garage concrete cleaners','Outdoor & Patio':'outdoor patio furniture cleaners','Pool & Spa Areas':'pool spa surface cleaning products','Auto & Fleet Interiors':'automotive fleet interior cleaners','Electronics & Screens':'electronics screen cleaning products','PC & Console Care':'computer console electronics cleaners','Appliance Filters, Fans & Humidifiers':'AC filters fans humidifier air purifier cleaning products','Commercial Restrooms':'commercial restroom cleaning products','Commercial Kitchens':'commercial kitchen cleaning chemicals','Janitorial Concentrates':'commercial janitorial concentrated cleaners','Tools & Disposable Supplies':'cleaning tools disposable supplies','Mops & Floor Machines':'mops floor scrubbers cleaning machines','Vacuums & Extractors':'vacuum carpet extractor cleaning machines','Brushes & Scrubbers':'cleaning brushes power scrubbers','Paper Products & Liners':'paper towels trash liners cleaning supplies','Specialty Adhesive & Gum':'adhesive gum removers cleaning','Rust, Lime & Calcium':'rust lime calcium removers'
};

app.get('/api/products/categories', (_req, res) => res.json({ categories: Object.keys(PRODUCT_QUERIES), liveCatalogEnabled: true, provider: process.env.CHANNEL3_API_KEY ? 'Channel3' : 'UPCitemdb' }));
app.get('/api/products', async (req, res) => {
  try {
    const category = String(req.query.category || 'All-Purpose Cleaners');
    const q = String(req.query.q || '').trim();
    const page = Math.max(1, Number(req.query.page || 1));
    const pageToken = String(req.query.pageToken || '');
    const limit = Math.min(60, Math.max(12, Number(req.query.limit || 36)));
    const search = q || PRODUCT_QUERIES[category] || `${category} cleaning products`;
    const cached = await pool.query(`SELECT id,title,brand,category,image_url,product_url FROM product_catalog WHERE ($1='' OR category=$1) AND to_tsvector('english',title||' '||coalesce(brand,'')) @@ plainto_tsquery('english',$2) ORDER BY title LIMIT $3 OFFSET $4`, [q ? '' : category, search, limit, (page-1)*limit]);
    if (cached.rows.length >= limit) return res.json({ products: cached.rows, page, source: 'cache', liveCatalogEnabled: true });
    let products=[], body={}, source='UPCitemdb';
    if (process.env.CHANNEL3_API_KEY) {
      const apiResponse = await fetch('https://api.trychannel3.com/v1/search', { method:'POST', headers:{'x-api-key':process.env.CHANNEL3_API_KEY,'content-type':'application/json'}, body:JSON.stringify({ query:search, limit, ...(pageToken ? { page_token: pageToken } : {}) }) });
      if (!apiResponse.ok) throw new Error(`Channel3 returned ${apiResponse.status}`);
      body = await apiResponse.json(); source='Channel3';
      products = (body.products || body.results || []).map(item => ({ id:String(item.id || crypto.createHash('sha256').update(item.title).digest('hex')), title:item.title, brand:item.brand?.name || item.brand || '', category, image_url:item.images?.[0]?.url || item.image_url || item.image || '', product_url:item.offers?.[0]?.url || item.url || '', raw:item }));
    } else {
      const params=new URLSearchParams({s:search,match_mode:'0',type:'product',offset:String((page-1)*5)});
      const apiResponse=await fetch(`https://api.upcitemdb.com/prod/trial/search?${params}`);
      if(!apiResponse.ok) throw new Error(`UPCitemdb returned ${apiResponse.status}`);
      body=await apiResponse.json();
      products=(body.items||[]).filter(item=>item.title).map(item=>({id:String(item.ean||crypto.createHash('sha256').update(item.title).digest('hex')),title:item.title,brand:item.brand||'',category,image_url:item.images?.[0]||'',product_url:item.offers?.[0]?.link||'',raw:item}));
    }
    for (const item of products) await pool.query(`INSERT INTO product_catalog(id,title,brand,category,image_url,product_url,raw_data) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO UPDATE SET title=excluded.title,brand=excluded.brand,category=excluded.category,image_url=excluded.image_url,product_url=excluded.product_url,raw_data=excluded.raw_data,updated_at=now()`, [item.id,item.title,item.brand,item.category,item.image_url,item.product_url,item.raw]);
    res.json({ products, page, source, liveCatalogEnabled:true, nextPageToken:body.next_page_token || body.nextPageToken || '' });
  } catch (error) { res.status(502).json({ error:'Live product catalog is not available.', detail:process.env.NODE_ENV==='development'?error.message:undefined }); }
});

app.post('/api/requests/guest', async (req, res) => {
  try {
    const data=req.body?.request;
    if(!data||typeof data!=='object') return res.status(400).json({error:'Request details are required.'});
    const phone=normalizePhone(data['guest contact phone']);
    const serviceType=String(data.service||'Cleaning service').slice(0,80);
    const requestCode=createCode('REQ');
    const result=await pool.query('INSERT INTO service_requests(user_id,request_code,service_type,request_data,preferred_date) VALUES(NULL,$1,$2,$3,$4) RETURNING *',[requestCode,serviceType,data,data['preferred date']||null]);
    const summary=Object.entries(data).map(([k,v])=>`${k}: ${Array.isArray(v)?v.join(', '):v}`).join('\n');
    let smsSent=false;try{smsSent=await sendOwnerSMS(`GUEST CLEANING REQUEST ${requestCode}\nPhone: ${phone}\n${summary}`)}catch(error){console.error('Guest SMS failed:',error.message)}
    const smsUrl=`sms:${OWNER_PHONE}?body=${encodeURIComponent(`Machado Cleaning request ${requestCode}\n${summary}`)}`;
    res.status(201).json({request:result.rows[0],requestCode,smsSent,smsUrl});
  }catch(error){res.status(400).json({error:error.message||'Unable to save the guest request.'})}
});

app.post('/api/requests', requireAuth, async (req, res) => {
  const data = req.body?.request;
  if (!data || typeof data !== 'object') return res.status(400).json({ error: 'Request details are required.' });
  const serviceType = String(data.service || 'Cleaning service').slice(0, 80);
  const requestCode = createCode('REQ');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query('INSERT INTO service_requests(user_id,request_code,service_type,request_data,preferred_date) VALUES($1,$2,$3,$4,$5) RETURNING *', [req.user.sub, requestCode, serviceType, data, data['preferred date'] || null]);
    await client.query('INSERT INTO activity_events(user_id,service_request_id,event_type,message) VALUES($1,$2,$3,$4)', [req.user.sub, result.rows[0].id, 'request_created', `${serviceType} request ${requestCode} was created.`]);
    if (data['referral code used']) {
      const ref = await client.query('SELECT id FROM users WHERE referral_code=$1', [String(data['referral code used']).trim().toUpperCase()]);
      if (ref.rows[0]) await client.query('INSERT INTO referral_uses(referrer_user_id,referred_user_id,referral_code) VALUES($1,$2,$3)', [ref.rows[0].id, req.user.sub, String(data['referral code used']).trim().toUpperCase()]);
    }
    await client.query('COMMIT');
    const phoneResult = await pool.query('SELECT phone_e164 FROM users WHERE id=$1', [req.user.sub]);
    const summary = Object.entries(data).map(([k,v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : v}`).join('\n');
    let smsSent = false;
    try { smsSent = await sendOwnerSMS(`Machado Cleaning request ${requestCode}\nClient: ${phoneResult.rows[0].phone_e164}\n${summary}`); }
    catch (smsError) { console.error('SMS notification failed:', smsError.message); }
    const smsUrl = `sms:${OWNER_PHONE}?body=${encodeURIComponent(`Machado Cleaning request ${requestCode}\n${summary}`)}`;
    res.status(201).json({ request: result.rows[0], requestCode, smsSent, smsUrl });
  } catch (error) { await client.query('ROLLBACK'); res.status(500).json({ error: 'Unable to save the request.' }); }
  finally { client.release(); }
});

app.get('/api/dashboard', requireAuth, async (req, res) => {
  const [user, requests, schedules, activity, visits, preferences] = await Promise.all([
    pool.query('SELECT phone_e164,avatar,referral_code,created_at FROM users WHERE id=$1', [req.user.sub]),
    pool.query('SELECT request_code,service_type,status,preferred_date,created_at FROM service_requests WHERE user_id=$1 ORDER BY created_at DESC LIMIT 30', [req.user.sub]),
    pool.query('SELECT service_type,starts_at,recurrence,status FROM schedules WHERE user_id=$1 ORDER BY starts_at ASC LIMIT 50', [req.user.sub]),
    pool.query('SELECT event_type,message,created_at FROM activity_events WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [req.user.sub]),
    pool.query('SELECT service_type,completed_at,notes FROM completed_visits WHERE user_id=$1 ORDER BY completed_at DESC LIMIT 100', [req.user.sub]),
    pool.query('SELECT likes,dislikes,future_preferences,contact_preference,updated_at FROM user_preferences WHERE user_id=$1', [req.user.sub])
  ]);
  res.json({ user: user.rows[0], requests: requests.rows, schedules: schedules.rows, activity: activity.rows, visits: visits.rows, stats:{ completedVisits:visits.rowCount, requests:requests.rowCount, upcoming:schedules.rows.filter(x=>new Date(x.starts_at)>new Date()).length }, preferences:preferences.rows[0] || {likes:'',dislikes:'',future_preferences:'',contact_preference:'text'} });
});

app.put('/api/preferences', requireAuth, async (req,res)=>{
  const likes=String(req.body.likes||'').slice(0,3000),dislikes=String(req.body.dislikes||'').slice(0,3000),future=String(req.body.future_preferences||'').slice(0,3000),contact=['text','phone'].includes(req.body.contact_preference)?req.body.contact_preference:'text';
  const {rows}=await pool.query(`INSERT INTO user_preferences(user_id,likes,dislikes,future_preferences,contact_preference) VALUES($1,$2,$3,$4,$5) ON CONFLICT(user_id) DO UPDATE SET likes=excluded.likes,dislikes=excluded.dislikes,future_preferences=excluded.future_preferences,contact_preference=excluded.contact_preference,updated_at=now() RETURNING *`,[req.user.sub,likes,dislikes,future,contact]);
  await pool.query('INSERT INTO activity_events(user_id,event_type,message) VALUES($1,$2,$3)',[req.user.sub,'preferences_updated','Cleaning preferences were updated.']);
  res.json({preferences:rows[0]});
});

app.listen(PORT, () => console.log(`Machado Cleaning API running on http://localhost:${PORT}`));
