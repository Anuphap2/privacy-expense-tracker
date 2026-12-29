# SlipLedger (Local-First Privacy Expense Tracker — Cloudflare Edition)

เว็บแอพบันทึกรายรับ-รายจ่ายแบบ PWA ที่อ่านสลิปธนาคารไทยบนเครื่องผู้ใช้ 100% ด้วย HTML5 Canvas + `tesseract.js` และซิงก์เฉพาะข้อมูลตัวเลขขึ้น Cloudflare D1 ผ่าน Hono บน Cloudflare Workers

## หลักการความเป็นส่วนตัว (Strict Privacy)
- รูปภาพสลิปทั้งหมดถูกประมวลผลด้วย HTML5 Canvas + `tesseract.js` (`tha+eng`) ในเบราว์เซอร์เท่านั้น
- ไม่มีการอัปโหลดไฟล์รูปภาพขึ้นเซิร์ฟเวอร์หรือ Storage ใดๆ (API `/api/*` ปฏิเสธ `image/*` และ `multipart/form-data` ด้วย `415`)
- ระบบ Web Share Target (`POST /share-target`) ถูกดักจับใน Service Worker (`public/sw.js`) เก็บใน Cache API ชั่วคราวในเครื่อง และลบทิ้งทันทีหลังอ่านเสร็จ
- ระบบเฝ้าดูโฟลเดอร์สลิป (`Folder Watcher`) เก็บ Directory Handle ใน IndexedDB บนเครื่องเท่านั้น ใช้ File System Access API (`FileSystemObserver` + Polling) ตรวจจับไฟล์รูปใหม่และส่งเข้า OCR ในเบราว์เซอร์อัตโนมัติ (มี fallback แบบเลือกโฟลเดอร์ที่จำไฟล์เก่าไว้สำหรับเบราว์เซอร์ที่ยังไม่รองรับ)

## การตั้งค่าและรันบนเครื่อง (Local Development)

1. ติดตั้ง Dependencies:
   ```bash
   npm install
   ```
2. สร้างไฟล์ `.dev.vars` (คัดลอกจาก `.dev.vars.example`):
   ```env
   APP_PASSWORD=your-secret-pin
   JWT_SECRET=your-long-random-secret-key
   ```
3. สร้างตารางใน Local D1:
   ```bash
   npm run db:migrate:local
   ```
4. รัน Dev Server (เสิร์ฟทั้ง React Frontend และ Hono Worker API ภายใต้โดเมนเดียวกัน):
   ```bash
   npm run dev
   ```
5. รัน Unit Tests และ Production Build:
   ```bash
   npm test
   npm run build
   ```

## การ Deploy ขึ้น Cloudflare (Free Tier)

1. สร้างฐานข้อมูล Cloudflare D1 และนำ `database_id` มาใส่ใน `wrangler.jsonc`:
   ```bash
   npx wrangler d1 create expense-tracker-db
   ```
2. รัน Migration บน Remote D1:
   ```bash
   npm run db:migrate:remote
   ```
3. ตั้งค่า Secrets สำหรับระบบล็อกอิน Single-User:
   ```bash
   npx wrangler secret put APP_PASSWORD
   npx wrangler secret put JWT_SECRET
   ```
4. Build และ Deploy:
   ```bash
   npm run deploy
   ```

## CI/CD อัตโนมัติด้วย GitHub Actions
ไฟล์ `.github/workflows/ci-cd.yml` จะทำงานอัตโนมัติทุกครั้งที่ push เข้า `main`:
1. **Verify:** รัน `npm ci`, `npm test` และ `npm run build`
2. **Deploy:** รัน `npm run db:migrate:remote` -> `npm run deploy` -> เช็ก `/api/health`

ตั้งค่า Secrets ใน GitHub Repository (`Settings -> Secrets and variables -> Actions`):
- `CLOUDFLARE_ACCOUNT_ID`: Account ID ของ Cloudflare
- `CLOUDFLARE_API_TOKEN`: Cloudflare API Token ที่มีสิทธิ์ `Workers Scripts: Edit`, `D1: Edit`, และ `Account Settings: Read`
