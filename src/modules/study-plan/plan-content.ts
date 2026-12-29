import type { CefrLevel, IeltsSkill } from '../../generated/prisma/client';
import type { PlanPhase } from './plan-calculator';

/** Shown to learners, so everything here is in Thai. The English is in src/i18n/en/plan.json. */
export interface Lesson {
  key: string;
  title: string;
  description: string;
  href?: string;
}

const lessons = (prefix: string, rows: [title: string, description: string, href?: string][]): Lesson[] =>
  rows.map(([title, description, href], i) => ({ key: `${prefix}:${i + 1}`, title, description, href }));

/** Grammar syllabus by level, in the order it is taught. */
export const GRAMMAR: Record<CefrLevel, Lesson[]> = {
  A1: lessons('grammar:a1', [
    ['Verb to be: am, is, are', 'แต่งประโยคแนะนำตัว 5 ประโยค ทั้งบอกเล่า ปฏิเสธ และคำถาม'],
    ['Present simple', 'เล่ากิจวัตรประจำวัน 6 ประโยค ระวังเติม s เมื่อประธานเป็น he, she, it'],
    ['A, an, the และคำนามพหูพจน์', 'เขียนของในห้อง 10 อย่าง ใส่ article และรูปพหูพจน์ให้ถูก'],
    ['There is และ There are', 'บรรยายบ้านหรือที่ทำงาน 6 ประโยค'],
    ['Can และ can’t', 'เขียนสิ่งที่ทำได้และทำไม่ได้อย่างละ 4 ประโยค'],
    ['Present continuous', 'บรรยายสิ่งที่คนรอบตัวกำลังทำ 6 ประโยค'],
    ['Past simple: กริยาปกติและผิดปกติ', 'เล่าเรื่องเมื่อวาน 8 ประโยค แล้วขีดเส้นใต้กริยาช่อง 2'],
    ['Prepositions of time and place', 'แต่งประโยคด้วย in, on, at อย่างละ 3 ประโยค'],
  ]),
  A2: lessons('grammar:a2', [
    ['Past simple กับ past continuous', 'เล่าเหตุการณ์ที่เกิดแทรกอีกเหตุการณ์ 5 ประโยค'],
    ['Comparatives และ superlatives', 'เปรียบเทียบสองเมือง 6 ประโยค ใช้ได้ทันทีใน Writing Task 1'],
    ['Going to, will และ present continuous', 'เขียนแผนสัปดาห์หน้า 6 ประโยค เลือกรูปอนาคตให้ตรงความหมาย'],
    ['Present perfect เบื้องต้น', 'เขียนประสบการณ์ที่เคยทำ 6 ประโยคด้วย ever, never, already, yet'],
    ['Countable และ uncountable nouns', 'แยกคำนาม 15 คำ แล้วใช้กับ much, many, a few, a little'],
    ['Have to, must และ should', 'เขียนกฎและคำแนะนำในที่ทำงานหรือโรงเรียน 8 ประโยค'],
    ['Adverbs of frequency and manner', 'เล่านิสัยตัวเอง 8 ประโยค วางตำแหน่ง adverb ให้ถูก'],
    ['เชื่อมประโยคด้วย because, so, although', 'รวมประโยคสั้น 6 คู่ให้เป็นประโยคเดียว'],
  ]),
  B1: lessons('grammar:b1', [
    ['Present perfect กับ past simple', 'เขียนคู่ประโยค 6 คู่ที่ต่างกันแค่ tense แล้วอธิบายความหมาย'],
    ['First และ second conditional', 'เขียนผลของนโยบายหนึ่งเรื่อง 6 ประโยค ใช้ใน Task 2 ได้'],
    ['Passive voice', 'เปลี่ยนประโยค active 8 ประโยคเป็น passive พบบ่อยในบทความ Reading'],
    ['Relative clauses', 'รวมประโยค 8 คู่ด้วย who, which, that, where'],
    ['Gerund และ infinitive', 'แต่งประโยคจากกริยา 10 คำที่ตามด้วยคนละรูป'],
    ['Reported speech', 'เล่าต่อคำพูดในข่าวหนึ่งข่าว 6 ประโยค'],
    ['Subject-verb agreement ในประโยคยาว', 'หาประธานจริงในประโยคยาว 8 ประโยคจากบทความ'],
    ['Linking words: however, therefore, in addition', 'เขียนย่อหน้า 80 คำ ใช้คำเชื่อมต่างกันอย่างน้อย 4 คำ'],
    ['Articles กับความหมายทั่วไปและเฉพาะ', 'ตรวจงานเขียนเก่าหนึ่งชิ้น แก้ a, an, the ทุกจุด'],
    ['Used to และ would', 'เปรียบเทียบอดีตกับปัจจุบัน 6 ประโยค ใช้ตอบ Speaking Part 1'],
  ]),
  B2: lessons('grammar:b2', [
    ['Complex sentences', 'เขียนประโยคที่มีอนุประโยค 8 ประโยค สลับตำแหน่งต้นและท้าย'],
    ['Third และ mixed conditionals', 'เขียนเหตุการณ์ในอดีตที่อาจเปลี่ยนไป 6 ประโยค'],
    ['Reduced relative clauses และ participle phrases', 'ย่อ relative clause 8 ประโยคให้กระชับ'],
    ['Nominalisation', 'เปลี่ยนกริยาเป็นคำนาม 10 คำแล้วแต่งประโยคแบบงานวิชาการ'],
    ['Modal verbs สำหรับความเป็นไปได้', 'เขียนความเห็นอย่างระวัง 8 ประโยคด้วย may, might, is likely to'],
    ['Passive แบบรายงาน: it is believed that', 'เขียนประโยคอ้างความเห็นทั่วไป 6 ประโยค'],
    ['ภาษาบรรยายแนวโน้มและสัดส่วน', 'บรรยายกราฟหนึ่งภาพ 6 ประโยค ห้ามใช้กริยาซ้ำ'],
    ['Parallel structure', 'แก้ประโยคที่มีรายการไม่ขนานกัน 8 ประโยค'],
    ['Concession: despite, whereas, while', 'เขียนโต้แย้งสองด้าน 6 ประโยค'],
    ['ใช้ comma และ semicolon', 'แก้ run-on sentence ในงานเขียนของตัวเอง'],
  ]),
  C1: lessons('grammar:c1', [
    ['Inversion เพื่อเน้น', 'เขียน 6 ประโยคด้วย not only, rarely, only when'],
    ['Cleft sentences', 'เน้นใจความ 6 ประโยคด้วย it is และ what'],
    ['Hedging ในงานวิชาการ', 'ปรับข้อสรุปที่แรงเกินไป 8 ประโยคให้มีน้ำหนักพอดี'],
    ['Ellipsis และ substitution', 'ตัดคำซ้ำในย่อหน้าของตัวเองโดยความหมายไม่เปลี่ยน'],
    ['Collocation ของคำนามนามธรรม', 'จับคู่กริยากับคำนาม 12 คู่ เช่น exert influence'],
    ['Cohesion โดยไม่พึ่งคำเชื่อม', 'เขียนย่อหน้า 120 คำ ใช้ reference และ synonym เชื่อมแทน'],
    ['Register: ทางการและไม่ทางการ', 'เขียนข้อความเดียวกันสองแบบ ใช้กับ General Training Task 1'],
    ['Complex noun phrases', 'ย่อย noun phrase ยาว 8 กลุ่มจากบทความวิชาการ'],
  ]),
  C2: lessons('grammar:c2', [
    ['Nuance ของ modal และ tense', 'อธิบายความต่างของประโยคใกล้เคียง 6 คู่'],
    ['Idiomatic language ที่ไม่ฝืน', 'เลือก idiom 8 สำนวน แล้วใช้พูดในบริบทจริง'],
    ['Rhetorical structure', 'วิเคราะห์โครงบทบรรณาธิการหนึ่งบทความ แล้วเขียนเลียนโครง'],
    ['แก้งานเขียนระดับประโยค', 'ลดคำในย่อหน้า 150 คำให้เหลือ 110 คำโดยใจความครบ'],
    ['Paraphrase หลายชั้น', 'เขียนใจความเดียวกัน 4 แบบ เปลี่ยนทั้งคำและโครงสร้าง'],
    ['Precision ของคำ', 'แทนคำกว้างอย่าง good, thing, big ในงานเก่าด้วยคำเฉพาะ'],
  ]),
};

const TOPICS: [key: string, topic: string][] = [
  ['education', 'Education'], ['environment', 'Environment'], ['health', 'Health'], ['work', 'Work and careers'],
  ['technology', 'Technology'], ['travel', 'Travel and tourism'], ['cities', 'Cities and housing'], ['food', 'Food and diet'],
  ['media', 'Media and advertising'], ['family', 'Family and society'], ['crime', 'Crime and law'], ['science', 'Science and research'],
  ['transport', 'Transport'], ['art', 'Art and culture'], ['sport', 'Sport and leisure'], ['money', 'Money and economy'],
  ['animals', 'Animals and wildlife'], ['energy', 'Energy and resources'], ['history', 'History and archaeology'], ['language', 'Language and communication'],
];

export const VOCABULARY: Lesson[] = [
  ...TOPICS.map(([key, topic]) => ({
    key: `vocab:${key}`,
    title: `คำศัพท์ ${topic}`,
    description: 'จดคำใหม่ 8 ถึง 10 คำพร้อม collocation ทวนคำของเมื่อวานก่อน แล้วแต่งประโยคจากคำที่ยากที่สุด 3 คำ',
  })),
];

/** Every few days the vocabulary slot goes to paraphrases taken from the Reading tests. */
export const PARAPHRASE: Lesson = {
  key: 'vocab:paraphrase',
  title: 'ฝึกคู่คำ paraphrase',
  description: 'เปิดการ์ดคู่คำจากข้อสอบจริงในเว็บ ทวนใบที่ยังจำไม่ได้',
  href: '/learning#paraphrase',
};

/** Technique pages of the web app (src/content/tips.ts there). */
export const READING_TIPS: Lesson[] = (
  [
    ['reading-strategy', 'วางแผน 20 นาทีต่อ passage'],
    ['paraphrase', 'อ่าน paraphrase ให้ออก'],
    ['true-false-not-given', 'True / False / Not Given'],
    ['matching-information', 'Matching information'],
    ['completion', 'Sentence / Summary completion'],
    ['matching-headings', 'Matching headings'],
    ['multiple-choice', 'Multiple choice'],
    ['yes-no-not-given', 'Yes / No / Not Given'],
  ] as const
).map(([slug, title]) => ({
  key: `tip:${slug}`,
  title: `เทคนิค ${title}`,
  description: 'อ่านขั้นตอน ลองทำตัวอย่างในหน้าเดียวกัน แล้วสรุปเป็นคำพูดของตัวเอง 3 บรรทัด',
  href: `/ielts-tips/${slug}`,
}));

type Drills = Record<PlanPhase, Lesson[]>;

const LISTENING_TEST = '/listening-mock-test/listening-1';
const speakingTest = (n: number) => `/speaking-mock-test/speaking-${n}/test`;

export const DRILLS: Record<Exclude<IeltsSkill, 'reading'>, Drills> = {
  listening: {
    foundation: lessons('listening:foundation', [
      ['ฟังคลิปสั้นพร้อม subtitle', 'เลือกคลิป 3 ถึง 5 นาที ฟังรอบแรกไม่เปิด subtitle รอบสองเปิด แล้วจดคำที่หูไม่ได้ยิน'],
      ['Dictation 10 ประโยค', 'ฟังทีละประโยคแล้วเขียนตาม เทียบกับบท ดูว่าพลาดเสียงท้ายคำหรือคำเชื่อม'],
      ['ฟังตัวเลข วันที่ และการสะกดชื่อ', 'จดเบอร์โทร ราคา วันที่ และชื่อที่สะกดทีละตัว อย่างละ 5 ชุด'],
    ]),
    skills: lessons('listening:skills', [
      ['Shadowing บทสนทนา', 'ฟังแล้วพูดตามทันที 5 นาที 3 รอบ จับจังหวะและคำที่ถูกกลืนเสียง'],
      ['ฟังบทบรรยายแล้วจดใจความ', 'เลือกบรรยาย 5 ถึง 8 นาที จดหัวข้อหลักและตัวอย่าง แล้วเล่ากลับ'],
      ['ฟังสำเนียงที่ไม่คุ้น', 'เลือกคลิปสำเนียง British, Australian หรือ Canadian ฟังสองรอบ จดคำที่ออกเสียงต่างไป'],
    ]),
    technique: lessons('listening:technique', [
      ['อ่านโจทย์ล่วงหน้าและเดาชนิดคำ', 'ทำ Listening Part 1 และ 2 ขีดคำสำคัญก่อนเสียงเริ่ม แล้วเดาว่าช่องว่างเป็นคำชนิดใด', LISTENING_TEST],
      ['จับตัวหลอกและคำแก้', 'ทำ Listening Part 3 จดทุกครั้งที่ผู้พูดเปลี่ยนใจหรือแก้ข้อมูล', LISTENING_TEST],
      ['ตามบรรยายใน Part 4', 'ฟังคำบอกทิศทางอย่าง moving on, in contrast แล้วเติมโน้ตให้ทัน', LISTENING_TEST],
    ]),
    mock: lessons('listening:mock', [
      ['Listening จับเวลาแล้วตรวจคำสะกด', 'ทำสอง part ติดกันโดยไม่หยุดเสียง แล้วแก้ข้อที่ผิดเพราะสะกดหรือพหูพจน์', LISTENING_TEST],
    ]),
  },
  writing: {
    foundation: lessons('writing:foundation', [
      ['เขียนย่อหน้าสั้น 80 คำ', 'เล่าเรื่องใกล้ตัวหนึ่งเรื่อง ใช้ไวยากรณ์ของสัปดาห์นี้อย่างน้อย 3 ครั้ง'],
      ['เขียนตามประโยคตัวอย่าง', 'เลือก 5 ประโยคจากบทความที่อ่าน แล้วเขียนใหม่ด้วยเรื่องของตัวเอง'],
      ['แก้งานเขียนของเมื่อก่อน', 'หยิบงานเก่าหนึ่งชิ้น แก้ tense, article และคำนามพหูพจน์'],
    ]),
    skills: lessons('writing:skills', [
      ['Topic sentence และการขยายความ', 'เขียนสองย่อหน้า ย่อหน้าละหนึ่งใจความ มีเหตุผลและตัวอย่างรองรับ'],
      ['วางโครงเรียงความ 3 หัวข้อ', 'ใช้หัวข้อละ 8 นาที เขียนแค่จุดยืน เหตุผลสองข้อ และตัวอย่าง'],
      ['Paraphrase โจทย์', 'เขียนประโยคเปิดของโจทย์ 5 ข้อโดยไม่ใช้คำเดิม'],
    ]),
    technique: lessons('writing:technique', [
      ['Task 1 ใน 20 นาที', 'เขียนอย่างน้อย 150 คำ Academic ต้องมี overview ส่วน General Training ต้องตอบครบทุก bullet', '/writing-mock-test'],
      ['Task 2 ใน 40 นาที', 'เขียนอย่างน้อย 250 คำ เผื่อ 5 นาทีวางโครงและ 5 นาทีตรวจ', '/writing-mock-test'],
      ['ประเมินงานตามเกณฑ์สี่ด้าน', 'ให้คะแนนงานล่าสุดตาม Task Response, Coherence, Lexical Resource และ Grammar แล้วแก้ด้านที่ต่ำสุด'],
    ]),
    mock: lessons('writing:mock', [
      ['เขียน Task 2 แบบวันสอบ', 'จับเวลา 40 นาที ห้ามเปิดพจนานุกรม แล้วนับข้อผิดที่เกิดซ้ำ', '/writing-mock-test'],
      ['เขียน Task 1 แบบวันสอบ', 'จับเวลา 20 นาที แล้วเทียบกับงานครั้งก่อนว่าแก้จุดเดิมได้หรือยัง', '/writing-mock-test'],
    ]),
  },
  speaking: {
    foundation: lessons('speaking:foundation', [
      ['พูดเรื่องตัวเอง 1 นาที', 'อัดเสียงเรื่องบ้าน งาน หรือการเรียน ฟังซ้ำแล้วพูดใหม่ให้ลื่นขึ้น'],
      ['ออกเสียงท้ายคำ', 'อ่านออกเสียงย่อหน้าหนึ่ง เน้นเสียง s, ed, t, d ท้ายคำ แล้วฟังเทียบ'],
      ['ตอบคำถามให้ยาวขึ้น', 'ตอบ 6 คำถาม ทุกคำตอบต้องมีเหตุผลหนึ่งข้อและตัวอย่างหนึ่งข้อ'],
    ]),
    skills: lessons('speaking:skills', [
      ['Speaking Part 1', 'ตอบคำถามเรื่องใกล้ตัว คำตอบละ 2 ถึง 3 ประโยค', speakingTest(1)],
      ['เล่าเรื่องต่อเนื่อง 2 นาที', 'เตรียม 1 นาที จดแค่คำสำคัญ แล้วพูดให้ครบเวลาโดยไม่หยุดนาน', speakingTest(1)],
      ['อธิบายความเห็นสองด้าน', 'เลือกหัวข้อของสัปดาห์นี้ พูดข้อดี ข้อเสีย และจุดยืนของตัวเอง', speakingTest(2)],
    ]),
    technique: lessons('speaking:technique', [
      ['Part 2 cue card', 'พูดให้ครบทุก bullet ภายใน 2 นาที แล้วฟังเสียงตัวเองหาคำที่ใช้ซ้ำ', speakingTest(1)],
      ['Part 3 คำถามเชิงนามธรรม', 'ตอบด้วยโครง ความเห็น เหตุผล ตัวอย่าง และข้อยกเว้น', speakingTest(2)],
    ]),
    mock: lessons('speaking:mock', [
      ['สัมภาษณ์เต็มชุดที่ 1', 'ทำครบ 3 parts โดยไม่หยุด อัดเสียงไว้แล้วจดจุดที่ติดขัด', speakingTest(1)],
      ['สัมภาษณ์เต็มชุดที่ 2', 'ทำครบ 3 parts โดยไม่หยุด เทียบกับรอบก่อนว่าลื่นขึ้นตรงไหน', speakingTest(2)],
    ]),
  },
};

export const REVIEW: Lesson = {
  key: 'review',
  title: 'ทบทวนข้อที่ผิดประจำสัปดาห์',
  description: 'เปิดเฉลยรอบล่าสุด แยกว่าผิดเพราะคำศัพท์ อ่านพลาด หรือเวลาไม่พอ แล้วจดสิ่งที่จะแก้สัปดาห์หน้า 1 ข้อ',
  href: '/reading-mock-test#history',
};

export const MOCKS: Record<'listening' | 'writing', Lesson> = {
  listening: { key: 'mock:listening', title: 'ข้อสอบ Listening เต็มชุด', description: 'ฟังรอบเดียว 40 ข้อ ห้ามหยุดเสียง แล้วตรวจคำตอบทันที', href: LISTENING_TEST },
  writing: { key: 'mock:writing', title: 'ข้อสอบ Writing เต็มชุด', description: 'ทำ Task 1 และ Task 2 ติดกันใน 60 นาที ห้ามเปิดพจนานุกรม', href: '/writing-mock-test' },
};
