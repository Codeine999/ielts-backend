# Bandwise API (backend ของ ielts-web)

Bun, Elysia, Zod, Prisma 7 และ PostgreSQL 19 + pgvector

## รันทั้งระบบด้วย Docker

โฟลเดอร์ `ielts-web` ต้องอยู่ข้างโฟลเดอร์นี้

```bash
cp .env.example .env            # ครั้งแรก
docker compose up -d --build
```

| บริการ | ที่อยู่ | เปลี่ยนพอร์ตใน `.env` |
| --- | --- | --- |
| เว็บ | http://localhost:3000 | `WEB_PORT` |
| API และเอกสาร | http://localhost:3001/api/docs | `API_PORT` |
| PostgreSQL | localhost:5434 | `POSTGRES_PORT` (แก้ใน `DATABASE_URL` ด้วย) |

ทุกครั้งที่ API เริ่มทำงาน จะรัน migration และเพิ่มข้อสอบที่ยังไม่มีให้เอง

## พัฒนาบนเครื่อง

```bash
docker compose up -d db
bun install
bun run db:deploy && bun run db:import
bun run dev
```

`bun test` เขียนข้อมูลทดสอบลงฐานข้อมูลใน `DATABASE_URL` ถ้าไม่อยากให้ปนกับข้อมูลจริง ให้ชี้ไปฐานข้อมูลอื่นก่อนรัน

## โครงสร้าง

แต่ละ feature อยู่ในโฟลเดอร์ของตัวเองใต้ `src/modules`

| ไฟล์ | หน้าที่ |
| --- | --- |
| `x.module.ts` | ประกอบชิ้นส่วน เป็นไฟล์เดียวที่รู้จัก feature อื่น |
| `x.controller.ts` | route, สิทธิ์, rate limit และ schema ของ request |
| `x.service.ts` | ขั้นตอนการทำงาน และคำสั่ง Prisma (ไม่มีชั้น repository แยก) |
| `dto/x.dto.ts` | Zod schema |
| `x-scoring.ts`, `x.calculator.ts` | สูตรล้วน ไม่แตะฐานข้อมูล ทดสอบได้ตรงๆ |

ตัวอย่างที่ครบทุกส่วนคือ `placement` และ `skill-profile` ของที่ใช้ร่วมกันอยู่ใน `src/common` เช่น `owner.util.ts` (ข้อมูลเป็นของใคร), `band-calculator.util.ts`, `cefr.util.ts` เพิ่ม feature ใหม่แล้วต่อที่ `src/app.module.ts` บรรทัดเดียว

`src/infra/llm` คือตัวกลางเรียก LLM ผ่าน OpenRouter (SDK `openai`) ไม่ผูกกับ feature ไหน ตั้งค่าด้วย `LLM_API_KEY` และ `LLM_MODEL` ใน `.env` service ที่จะใช้ให้รับ `LlmAdapter` เข้ามาแบบเดียวกับที่ `src/app.module.ts` ส่งให้ตัวตรวจ Writing

```ts
const { data } = await llm.generateObject({
  name: 'word_help',
  schema: z.object({ meaning: z.string(), example: z.string() }),
  system: 'Explain the word to a Thai learner.', // กฎ ห้ามใส่ข้อความของผู้ใช้ตรงนี้
  user: word,
  model: 'anthropic/claude-haiku-5.5', // ไม่ใส่ = LLM_MODEL
});
```

ถ้าไม่มี key `createLlm()` คืน `null` ให้แต่ละ feature ตัดสินใจเองว่าจะทำอย่างไร ส่วนเมื่อเรียกไม่สำเร็จจะ throw `LlmException` (502 หรือ 504)

`src/lib/ai` คือความสามารถที่ข้อสอบใช้: ตรวจ Writing (LLM, prompt อยู่ใน `llm-writing-grader.ts` ถ้าไม่มี key ใช้สูตรนับคำแทน), ตรวจ Speaking (ยังเป็นสูตร `rule_based`), ถอดเสียงและสร้างเสียง (ยังไม่เชื่อม ตอบ 501) ผลที่ได้ถูกตรวจกับ `assessment.schema.ts` ก่อนบันทึก

Writing และ Speaking ตรวจทีละ task ด้วย `/api/ai-grading` การตรวจไม่ปิดข้อสอบ ส่วนการส่ง (`submit`) ไม่เรียกตัวตรวจ สถานะคือ `submitted` จนกว่าทุก task จะมีคะแนนจึงเป็น `graded` โดย task เรียงความที่ว่างได้ 0 ทันทีและไม่ถูกส่งไปตรวจ

ตัวเลขหน้าโปรไฟล์: เว็บเรียก `POST /api/users/me/check-in` ตอนเปิดแอป (หรือ `GET /api/users/me/stats` เพื่ออ่านอย่างเดียว) เวลาฝึกรวมนับตอนส่งข้อสอบ คือตั้งแต่ `POST /api/attempts` จนส่ง หักช่วง `/pause` ถึง `/resume` และไม่เกินเวลาของข้อสอบ (ไม่จับเวลาได้ 2 เท่า)

`src/modules/exam-content` เก็บรูปแบบข้อสอบของแต่ละทักษะไว้คนละโฟลเดอร์ รวมที่ `registry.ts` endpoint, การตรวจไฟล์ และการนำเข้าใช้โค้ดชุดเดียวกัน

## สองภาษา

ฐานข้อมูลเก็บคำอธิบายเฉลย งานในแผนเรียน และเฉลยแบบวัดระดับเป็นภาษาไทย คำขอที่มี header `X-Lang: en` ได้คำตอบเป็นภาษาอังกฤษ ไม่มี header นี้คือภาษาไทย

- คำแปลอยู่ใน `src/i18n/en/*.json` (ข้อสอบชุดละไฟล์, `plan.json`, `placement.json`) key คือข้อความไทยเดิมทั้งข้อความ จึงไม่ต้องแก้ฐานข้อมูล และใช้กับแผนและผลสอบเก่าได้ด้วย
- แก้ข้อความไทยแล้วต้องแก้ key ในไฟล์คำแปลด้วย ข้อความที่ไม่มีคำแปลจะแสดงเป็นภาษาไทย `bun test test/localize.test.ts` บอกว่าข้อความไหนใน `prisma/data` ยังไม่ได้แปล
- ข้อสอบที่เพิ่มผ่าน API ให้เพิ่มไฟล์คำแปลเอง แล้ว build API ใหม่
- `/api/admin/*` ส่งข้อความเดิมเสมอ
- ผลตรวจ Writing จาก AI เขียนตาม `X-Lang` ตอนที่ส่งตรวจ และเก็บภาษาไว้ใน `feedback.language` ไม่ตรวจซ้ำเมื่อเปลี่ยนภาษา จึงไม่เสียเครดิตเพิ่ม

## เพิ่มหรือแก้ข้อสอบ

ข้อสอบอยู่ใน `prisma/data/<reading|listening|writing|speaking>/<id>.json` ไฟล์ละ 1 ชุด (คัดลอกชุดเดิมมาแก้ได้) ดูรูปแบบเต็มที่ `GET /api/exam-content/<skill>/schema` แล้วรัน

```bash
bun run db:import                    # เพิ่มชุดที่ยังไม่มี ไม่แตะชุดเดิม
bun run db:import listening          # เฉพาะทักษะเดียว
bun run db:import reading --force    # แทนที่ชุดที่เนื้อหาเปลี่ยน
```

`--force` ลบคำถามเดิมของชุดนั้น คำตอบที่ผู้ใช้เคยส่งในชุดนั้นจึงหายไปด้วย
สคริปต์จะหยุดถ้าเลขข้อ เฉลย หรือข้อความหลักฐานไม่ตรงกับบทความ ส่วน `POST /api/admin/exam-content/<skill>/validate` บอกเพิ่มว่าต่างจากข้อสอบจริงตรงไหน เช่น จำนวนข้อหรือจำนวนคำ

Academic Reading: ใส่ `"module": "Academic"` ในไฟล์ Listening: บทพูดหนึ่งบรรทัดต่อหนึ่งย่อหน้าแบบ `ชื่อ: ข้อความ`

`bun run db:seed` เพิ่มผู้ใช้ตัวอย่างและข้อสอบทักษะอื่น แต่เขียนทับข้อมูลตัวอย่างเดิม ใช้กับฐานข้อมูลสำหรับพัฒนาเท่านั้น

## ข้อสอบแยกตามการสอบและทักษะ

`/api/ielts/<listening|reading|writing|speaking>/attempts` เริ่ม, บันทึก, พัก, ส่ง, ดูประวัติ และลบ ของทักษะนั้นเท่านั้น (ใช้ `testId` ของทักษะอื่นจะได้ 404)

- แต่ละทักษะมี controller และ service ของตัวเองใน `src/modules/attempts/ielts/<ทักษะ>` ของที่ใช้ร่วมกันอยู่ใน `ielts/shared`
- วงจรของการสอบ (เริ่ม บันทึก จับเวลา โควตา guest ส่ง) อยู่ที่ `ielts/shared/attempts.service.ts`
- การตรวจของแต่ละทักษะอยู่ที่ `<ทักษะ>/<ทักษะ>.grader.ts` reading กับ listening ใช้ `shared/objective.grader.ts`
- Listening ที่ยังทำอยู่จะได้ `elapsedSeconds` และ `timeline` (ไฟล์เสียง, วินาทีที่เริ่ม, ความยาว ของแต่ละ part) เพิ่ม
- `POST .../attempts/submit` เริ่มและส่งในคำขอเดียว (หน้าเขียน Writing ใช้ตัวนี้)
- หน้าเว็บเรียก `/api/ielts/...` แล้ว ส่วน `/api/attempts` และ `/api/tests/:id/submit` เดิมยังใช้ได้

### เพิ่มข้อสอบผ่าน API

`POST /api/admin/ielts/<listening|reading|writing|speaking>` (บัญชี admin) body คือไฟล์ข้อสอบจาก `prisma/data/<ทักษะ>/` แต่ละเส้นอยู่ใน controller และ service ของทักษะนั้น

```bash
jq '. + {id: "listening-2", title: "Listening Test 2"}' prisma/data/listening/listening-1.json |
  curl -X POST http://localhost:3001/api/admin/ielts/listening \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d @-
```

สร้างใหม่ตอบ 201, เนื้อหาเดิมตอบ 200 (`unchanged`), id ซ้ำแต่เนื้อหาต่างตอบ 409 ต้องใส่ `?replace=true` ซึ่งลบคำตอบที่เคยส่งในชุดนั้น
listening จะได้ `partsWithoutAudio` บอกว่า part ไหนยังต้องแนบเสียง ดูรูปแบบ body ได้ที่ `GET /api/exam-content/<ทักษะ>/schema`
เส้นรวม `POST /api/admin/ielts/add` (body มี field `skill`) ยังใช้ได้

### ข้อสอบ Listening สำหรับลองระบบ

```bash
bun run mock:listening path/to/audio.mp3
```

สุ่มโจทย์ 4 part 40 ข้อ อัปโหลดไฟล์เดียวกันเข้า R2 ให้ทุก part แล้วพิมพ์เฉลยออกมา โจทย์ไม่เกี่ยวกับเสียง ใช้ลองห้องสอบเท่านั้น id ต้องขึ้นต้นด้วย `listening-` หน้าเว็บจึงรู้ว่าเป็น Listening

## คะแนนและ level

- ส่งข้อสอบ**ทั้งชุด**แล้วได้ band ถ้าสูงกว่าเดิมจะแทนใน `academic*Band` หรือ `general*Band` ชุดที่ใช้ได้ทั้งสองแบบนับตาม `testModule` ใน profile
- `GET /api/users/me` คืน `scores.academic` และ `scores.general` โดย `overall` คิดใหม่ทุกครั้งจากสี่ทักษะ (มีเมื่อครบสี่) และ `level`
- 1 XP = 1 level เริ่มที่ level 1 อัตราคิดจาก level ตอนส่ง แก้ได้ที่ `src/common/utils/level.util.ts`

| ทำอะไร | level 1–9 | 10–14 | 15+ |
| --- | --- | --- | --- |
| โบนัสครบทั้งสี่ทักษะ (ทั้งชุด) | +5 | +5 | +2.5 |
| ทั้งชุดของ Listening, Writing, Speaking | +1 | +0.2 | +0.1 |
| ทั้งชุดของ Reading | +0.5 | +0.2 | +0.1 |
| ทีละ part หรือ task | +0.15 | +0.1 | +0.05 |

ส่งกระดาษเปล่าและ guest ไม่ได้ XP ฝึกหลาย part ได้ไม่เกินค่าของทั้งชุด

## ไฟล์เสียงบน Cloudflare R2

ตัวเชื่อมอยู่ที่ `src/common/storage/storage.service.ts` ใช้ S3 client ของ Bun ไม่ต้องลง library เพิ่ม

### ตั้งค่าครั้งแรก

1. Cloudflare dashboard → R2 → Create bucket เช่น `bandwise-audio`
2. ในหน้า bucket → Settings เปิดให้อ่านได้: ผูก Custom Domain (production) หรือเปิด Public Development URL ที่ลงท้าย `r2.dev` (ใช้ตอน dev เท่านั้น เพราะถูกจำกัดความเร็ว)
3. R2 → Manage API Tokens → สร้าง token สิทธิ์ Object Read & Write เฉพาะ bucket นี้
4. ใส่ใน `.env`

```bash
STORAGE_ENDPOINT="https://<ACCOUNT_ID>.r2.cloudflarestorage.com"   # ไม่ต้องมีชื่อ bucket
STORAGE_BUCKET="bandwise-audio"
STORAGE_PUBLIC_BASE_URL="https://audio.example.com"                # ที่อยู่จากข้อ 2
STORAGE_ACCESS_KEY_ID="..."
STORAGE_SECRET_ACCESS_KEY="..."
```

5. ตรวจว่าต่อได้ แล้วเริ่ม API ใหม่

```bash
bun run storage:check              # อัปโหลดไฟล์ทดสอบ อ่านผ่าน public URL แล้วลบ
docker compose up -d --build api
```

ถ้าจะอัปโหลดจากหน้าเว็บ (เบราว์เซอร์) ต้องตั้ง CORS Policy ของ bucket ด้วย ส่วน `curl` และการเล่นด้วย `<audio>` ไม่ต้อง

```json
[{ "AllowedOrigins": ["http://localhost:3000"], "AllowedMethods": ["PUT"], "AllowedHeaders": ["Content-Type"] }]
```

### ใส่เสียงให้ข้อสอบ Listening

วิธีสั้น อัปโหลดและแนบให้ทุก part ในคำสั่งเดียว ใส่ไฟล์เดียวก็ได้ถ้าจะใช้เสียงเดียวกันทุก part คำตอบเดิมไม่หาย

```bash
bun run listening:audio listening-1 P1.mp3 P2.mp3 P3.mp3 P4.mp3
```

หรือทำทีละขั้นผ่าน API

ความยาวไฟล์กลายเป็นเวลาของ part นั้น (`durationSeconds`) เมื่อครบทุก part เวลาของทั้งชุดคือผลรวม ช่วงอ่านโจทย์และตรวจคำตอบจึงต้องอยู่ในไฟล์เสียง ต้องมี `jq` และ `ffprobe`

```bash
API=http://localhost:3001/api
PAPER=listening-1 PART=P1 FILE=part1.mp3
TOKEN=$(curl -s $API/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"<admin email>","password":"<password>"}' | jq -r .data.tokens.accessToken)
BASE=$API/admin/exam-content/listening/papers/$PAPER/parts/$PART
AUTH="Authorization: Bearer $TOKEN"
JSON='Content-Type: application/json'

# 1. ขอ URL  2. อัปโหลดตรงเข้า R2  3. แนบเข้า part
UPLOAD=$(curl -s -X POST $BASE/audio-upload-url -H "$AUTH" -H "$JSON" -d '{"contentType":"audio/mpeg"}')
curl -f -X PUT "$(jq -r .data.uploadUrl <<<"$UPLOAD")" -H 'Content-Type: audio/mpeg' --data-binary @$FILE
DURATION=$(ffprobe -v error -show_entries format=duration -of csv=p=0 $FILE | awk '{print int($1 + 0.999)}')
curl -X PUT $BASE/audio -H "$AUTH" -H "$JSON" \
  -d "{\"objectKey\": $(jq .data.objectKey <<<"$UPLOAD"), \"durationSeconds\": $DURATION}"
```

`bun run db:import listening --force` หรือ `?replace=true` จะเขียนข้อสอบใหม่จากไฟล์ JSON เสียงที่แนบไว้จะหลุด ต้องแนบใหม่

ไฟล์อัดเสียง Speaking ของผู้ใช้อัปโหลดเข้า bucket เดียวกัน (โฟลเดอร์ `speaking/`) เมื่อ bucket เปิด public ใครรู้ URL ก็เปิดได้ ก่อนใช้อัดเสียงจริงควรแยกเป็น bucket ปิด

## Speaking

ห้องสอบเล่นคำถาม อัดคำตอบทีละข้อ และถ้าผู้สอบที่ล็อกอินแล้วติ๊กยินยอม จะอัปโหลดเข้าบัญชีไว้ฟังย้อนหลัง ยังไม่มีการตรวจให้คะแนน

**เก็บเสียงคำตอบ** ต้องมี bucket อีกอันที่**ปิด public access**

1. สร้าง bucket ใน R2 และให้ API token เดิมมีสิทธิ์ Object Read & Write กับ bucket นี้ด้วย
2. ใส่ `STORAGE_PRIVATE_BUCKET="ชื่อ-bucket"` ใน `.env` แล้ว `docker compose up -d api`
3. แนะนำให้ตั้ง lifecycle rule ของ bucket ให้ลบ prefix `speaking/` ตามอายุที่ต้องการ เช่น 30 วัน

ไฟล์อัปโหลดผ่าน API จึงไม่ต้องตั้ง CORS และเล่นกลับด้วยลิงก์ที่หมดอายุใน 1 ชั่วโมง ไม่ตั้งค่า เว็บก็ยังสอบได้โดยเสียงอยู่ในเบราว์เซอร์

**เสียงกรรมการ** สร้างครั้งเดียวต่อชุดด้วย TTS ของ OpenRouter เก็บใน bucket public (ต้องมี `LLM_API_KEY`) ไม่ได้สร้าง เว็บจะใช้เสียงของเบราว์เซอร์แทน

```bash
bun run speaking:audio                      # ทุกชุดที่ยังไม่มีเสียง
bun run speaking:audio speaking-1 --force   # อัดชุดนี้ใหม่ เช่นหลังเปลี่ยน TTS_VOICE
```

| endpoint | ทำอะไร |
| --- | --- |
| `GET /api/ielts/speaking/recordings` | server นี้เก็บเสียงได้ไหม |
| `POST /api/ielts/speaking/attempts/:id/recordings` | multipart: `sectionId`, `questionIndex`, `durationSeconds`, `file` (ไม่เกิน 10 MB) |
| `GET /api/ielts/speaking/attempts/:id/recordings` | ลิงก์ฟังย้อนหลัง |

## โฆษณา

หน้าเว็บส่วน `(site)` แสดงโฆษณาหนึ่งชิ้นเหนือ footer จาก `GET /api/ads` ผู้ใช้ที่มี subscription ที่ยังไม่หมดอายุ และ admin ได้ `ad: null` จึงไม่เห็น ห้องสอบไม่มีโฆษณา

จัดการด้วยบัญชี admin ที่ `/api/admin/ads` (`GET`, `POST`, `PATCH /:id`, `DELETE /:id`) ต้องมี `title` และ `targetUrl` ส่วน `description`, `imageUrl`, `startsAt`, `endsAt`, `isActive` ไม่บังคับ ถ้ามีหลายชิ้นจะสุ่มแสดง

## เข้าสู่ระบบด้วย Google

ไม่ตั้งค่า เว็บจะซ่อนปุ่ม Google และใช้อีเมลกับรหัสผ่านได้ตามปกติ

1. [Google Cloud Console](https://console.cloud.google.com/auth/clients) → สร้าง OAuth client ประเภท **Web application**
2. ใส่ Authorized redirect URI เป็นที่อยู่ของ**เว็บ** ไม่ใช่ของ API: `http://localhost:3000/api/auth/google/callback` และ `https://<โดเมนจริง>/api/auth/google/callback`
3. ใส่ `GOOGLE_CLIENT_ID` และ `GOOGLE_CLIENT_SECRET` ใน `.env` แล้ว `docker compose up -d --build api`

ที่อยู่ของเว็บอ่านจากค่าแรกใน `CORS_ORIGIN` ต้องตรงกับที่ลงทะเบียนไว้

การจับคู่บัญชี (`resolveGoogleAccount` ใน `src/modules/auth/auth.service.ts`)

| สิ่งที่เจอ | ผล |
| --- | --- |
| มีบัญชีที่ผูก Google นี้แล้ว | เข้าบัญชีนั้น แม้อีเมลที่ Google จะเปลี่ยนไป |
| มีบัญชีอีเมลเดียวกันที่ยังไม่ผูก | ผูกเข้าบัญชีเดิม **ลบรหัสผ่านและออกจากระบบทุกเครื่อง** |
| ไม่มี | สร้างบัญชีใหม่ที่ไม่มีรหัสผ่าน |

ที่ต้องลบรหัสผ่านเพราะตอนสมัครเราไม่ได้ยืนยันอีเมล คนอื่นอาจสมัครด้วยอีเมลนี้ดักไว้ก่อนเจ้าของตัวจริง ถ้าวันหลังมีการยืนยันอีเมล บัญชีที่ยืนยันแล้วไม่ต้องลบ

refresh token อยู่ใน cookie `bw_refresh` (httpOnly) ไม่อยู่ใน response body แล้ว เรียก API ด้วย `curl` ใช้ `accessToken` ได้เหมือนเดิม

## Vector

ตาราง `passage_embeddings` เก็บ vector ของแต่ละย่อหน้าแยกตามชื่อโมเดล ค้นด้วย `ORDER BY embedding <=> $1::vector`
ตอนนี้ตารางยังว่าง ต้องเลือกโมเดล embedding และเขียนส่วนสร้าง vector ก่อนใช้ค้นหา

## ก่อนขึ้น production

ตั้ง `NODE_ENV=production`, `JWT_ACCESS_SECRET`, `POSTGRES_PASSWORD` และ `BILLING_WEBHOOK_SECRET` ใหม่ ค่าใน `.env.example` ใช้สำหรับพัฒนาเท่านั้น
