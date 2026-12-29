import type { CefrLevel } from '../../generated/prisma/client';

export const PLACEMENT_AREAS = ['grammar', 'vocabulary', 'reading'] as const;
export type PlacementArea = (typeof PLACEMENT_AREAS)[number];

/** Skills the test cannot measure without audio or a grader. The learner rates them instead. */
export const SELF_RATED_SKILLS = ['listening', 'writing', 'speaking'] as const;
export type SelfRatedSkill = (typeof SELF_RATED_SKILLS)[number];

export interface PlacementItem {
  id: string;
  area: PlacementArea;
  level: CefrLevel;
  /** Key of PLACEMENT_TEXTS, for reading items. */
  text?: string;
  prompt: string;
  options: readonly [string, string, string, string];
  /** Index of the right option. Never sent before the test is submitted. */
  answer: number;
  /** Shown after submission. The English is in src/i18n/en/placement.json. */
  why: string;
}

/** Raise this when items change. Older results keep their level but lose the item review. */
export const PLACEMENT_VERSION = 1;
export const PLACEMENT_MINUTES = 20;

export const PLACEMENT_TEXTS: Record<string, { title: string; paragraphs: string[] }> = {
  notice: {
    title: 'Riverside Café',
    paragraphs: ['Open Monday to Friday, 8 am to 6 pm.', 'Saturday, 9 am to 1 pm.', 'Closed on Sunday.'],
  },
  email: {
    title: 'An email from Ben',
    paragraphs: [
      "Hi Nok,",
      "Thanks for inviting me to your party on Saturday. I'd love to come, but I finish work at seven, so I'll be about an hour late. I can bring some fruit or a cake. Which would you like?",
      'My brother is staying with me this weekend. Is it all right if he comes too?',
      'See you soon, Ben',
    ],
  },
  bakery: {
    title: 'Bread from the neighbours',
    paragraphs: [
      "When Marta Silva's local bakery closed, she decided to bake for her neighbours herself. She began with ten loaves a week, made in her own kitchen before work. Within three months she had more orders than her oven could manage, and she had to choose between saying no to customers and finding a bigger place.",
      'She did neither. Instead, she asked four neighbours who already enjoyed baking to make bread in their own homes, using her recipes. Today the group bakes two hundred loaves a week, and none of them has given up their normal job.',
    ],
  },
  office: {
    title: 'Walls and conversation',
    paragraphs: [
      'For years, offices were designed on the assumption that workers who could see one another would talk more. Walls came down, and long shared tables went up. When researchers fitted staff at two companies with devices that recorded who spoke to whom, however, they found the opposite. After the move to an open-plan floor, time spent in face-to-face conversation fell sharply, while the number of emails rose.',
      'The researchers suggest that people who feel constantly observed protect their attention in other ways: they put on headphones, avoid eye contact and type a message to a colleague sitting a few metres away.',
    ],
  },
  maps: {
    title: 'What maps leave out',
    paragraphs: [
      'It is tempting to treat a map as a neutral record of what is there. Yet every map is an argument about what matters. The surveyor who marks a footpath but omits the settlement beside it has made a judgement, whether or not it was a conscious one, and those who later rely on the map inherit that judgement without seeing it.',
      'Digital maps have not escaped the problem; they have merely buried it deeper. When a service highlights the businesses that pay to appear, the omission of the rest is not announced. The user sees a complete picture, and completeness, as much as inaccuracy, is what deceives.',
    ],
  },
  memoir: {
    title: 'From a book review',
    paragraphs: [
      "To call the minister's memoir evasive would be to credit it with more cunning than it possesses. An evasive book knows what it is avoiding. This one strolls past the great scandals of its period with the untroubled air of a man admiring the scenery, and it is only when he pauses, for eleven loving pages, over the restoration of a staircase that one begins to suspect he noticed nothing else.",
    ],
  },
};

/** Ten items per area, easiest first: one A1, two each from A2 to C1, one C2. */
export const PLACEMENT_ITEMS: readonly PlacementItem[] = [
  {
    id: 'g1', area: 'grammar', level: 'A1',
    prompt: 'My sister ___ in a hospital. She is a nurse.',
    options: ['work', 'works', 'working', 'to work'], answer: 1,
    why: 'ประธานเอกพจน์ my sister ใน present simple กริยาต้องเติม s',
  },
  {
    id: 'g2', area: 'grammar', level: 'A2',
    prompt: 'We ___ dinner when the phone rang.',
    options: ['have', 'are having', 'have had', 'were having'], answer: 3,
    why: 'เหตุการณ์ที่กำลังเกิดในอดีตแล้วมีอีกอย่างแทรก ใช้ past continuous',
  },
  {
    id: 'g3', area: 'grammar', level: 'A2',
    prompt: 'This bag is ___ than the one I bought last year.',
    options: ['lighter', 'more light', 'lightest', 'light'], answer: 0,
    why: 'มี than จึงเป็นการเปรียบเทียบขั้นกว่า คำสั้นอย่าง light เติม er',
  },
  {
    id: 'g4', area: 'grammar', level: 'B1',
    prompt: 'If I ___ more free time, I would learn to play the piano.',
    options: ['have', 'would have', 'had', 'will have'], answer: 2,
    why: 'สมมติสิ่งที่ไม่จริงในปัจจุบัน ฝั่ง if ใช้ past simple อีกฝั่งใช้ would',
  },
  {
    id: 'g5', area: 'grammar', level: 'B1',
    prompt: 'She has worked here ___ 2019.',
    options: ['for', 'since', 'from', 'during'], answer: 1,
    why: 'since ใช้กับจุดเริ่มต้น เช่น ปี ส่วน for ใช้กับระยะเวลา',
  },
  {
    id: 'g6', area: 'grammar', level: 'B2',
    prompt: 'By the time the firefighters arrived, the fire ___ to the next building.',
    options: ['has already spread', 'was already spread', 'already spreads', 'had already spread'], answer: 3,
    why: 'ไฟลามเสร็จก่อนอีกเหตุการณ์ในอดีต จึงใช้ past perfect',
  },
  {
    id: 'g7', area: 'grammar', level: 'B2',
    prompt: 'The new library, ___ was designed by a local architect, opens in May.',
    options: ['which', 'that', 'what', 'where'], answer: 0,
    why: 'ส่วนขยายที่คั่นด้วยจุลภาคใช้ which ใช้ that ไม่ได้',
  },
  {
    id: 'g8', area: 'grammar', level: 'C1',
    prompt: 'Not until the final results came in ___ how close the vote had been.',
    options: ['anyone realised', 'anyone did realise', 'did anyone realise', 'realised anyone'], answer: 2,
    why: 'ขึ้นต้นด้วย Not until ประโยคหลักต้องสลับกริยาช่วยมาหน้าประธาน',
  },
  {
    id: 'g9', area: 'grammar', level: 'C1',
    prompt: '___ the instructions more carefully, I would not have damaged the machine.',
    options: ['Had I read', 'If I read', 'Would I read', 'Have I read'], answer: 0,
    why: 'Had I read = If I had read เป็นเงื่อนไขในอดีตที่ไม่ได้เกิดขึ้นจริง',
  },
  {
    id: 'g10', area: 'grammar', level: 'C2',
    prompt: 'The proposal is worth considering, ___ only because no one has offered a better one.',
    options: ['so', 'even', 'if', 'such'], answer: 2,
    why: 'if only because แปลว่า อย่างน้อยก็เพราะ ใช้บอกเหตุผลขั้นต่ำสุด',
  },

  {
    id: 'v1', area: 'vocabulary', level: 'A1',
    prompt: "I'm thirsty. Can I have a glass of ___?",
    options: ['bread', 'chair', 'water', 'rice'], answer: 2,
    why: 'thirsty แปลว่า กระหายน้ำ',
  },
  {
    id: 'v2', area: 'vocabulary', level: 'A2',
    prompt: 'The train was ___, so we waited on the platform for forty minutes.',
    options: ['late', 'early', 'cheap', 'short'], answer: 0,
    why: 'ต้องรอนานเพราะรถไฟมาช้า',
  },
  {
    id: 'v3', area: 'vocabulary', level: 'A2',
    prompt: "Don't forget to ___ the lights when you leave the room.",
    options: ['get off', 'take off', 'put off', 'turn off'], answer: 3,
    why: 'turn off แปลว่า ปิดไฟหรือเครื่องใช้ไฟฟ้า',
  },
  {
    id: 'v4', area: 'vocabulary', level: 'B1',
    prompt: 'The doctor gave me some good ___ about sleeping better.',
    options: ['advise', 'advice', 'suggestion', 'warning'], answer: 1,
    why: 'advice เป็นคำนามนับไม่ได้ จึงใช้กับ some ได้ ส่วน advise เป็นกริยา',
  },
  {
    id: 'v5', area: 'vocabulary', level: 'B1',
    prompt: 'The company decided to ___ the meeting until next week because two people were ill.',
    options: ['cancel', 'refuse', 'postpone', 'prevent'], answer: 2,
    why: 'postpone แปลว่า เลื่อนออกไป เข้ากับ until next week',
  },
  {
    id: 'v6', area: 'vocabulary', level: 'B2',
    prompt: 'The two reports reached the same conclusion, although they were written ___ of each other.',
    options: ['separately', 'independently', 'individually', 'apart'], answer: 1,
    why: 'independently of แปลว่า โดยไม่เกี่ยวข้องกัน คำอื่นไม่ใช้กับ of',
  },
  {
    id: 'v7', area: 'vocabulary', level: 'B2',
    prompt: 'The scheme was supposed to ___ traffic, but the roads are busier than ever.',
    options: ['loosen', 'relax', 'soften', 'ease'], answer: 3,
    why: 'ease traffic เป็นคำที่ใช้คู่กัน แปลว่า ทำให้รถติดน้อยลง',
  },
  {
    id: 'v8', area: 'vocabulary', level: 'C1',
    prompt: 'Critics argue that the figures are ___, because they leave out anyone who has stopped looking for work.',
    options: ['misleading', 'misguided', 'misplaced', 'misread'], answer: 0,
    why: 'misleading ใช้กับข้อมูลที่ชวนให้เข้าใจผิด ส่วน misguided ใช้กับความคิดหรือการกระทำ',
  },
  {
    id: 'v9', area: 'vocabulary', level: 'C1',
    prompt: 'The evidence is far from conclusive, so the committee was ___ to recommend a change in the law.',
    options: ['averse', 'reluctant', 'opposed', 'resistant'], answer: 1,
    why: 'reluctant ตามด้วย to + กริยา ส่วนอีกสามคำตามด้วย to + คำนาม',
  },
  {
    id: 'v10', area: 'vocabulary', level: 'C2',
    prompt: 'His apology was so ___ that nobody believed he regretted a thing.',
    options: ['contrite', 'heartfelt', 'candid', 'perfunctory'], answer: 3,
    why: 'perfunctory แปลว่า ทำพอเป็นพิธี ไม่ใส่ใจจริง',
  },

  {
    id: 'r1', area: 'reading', level: 'A1', text: 'notice',
    prompt: 'When can you have lunch at the café at 2 pm?',
    options: ['On Saturday', 'On Friday', 'On Sunday', 'Every day'], answer: 1,
    why: 'วันศุกร์เปิดถึงหกโมงเย็น วันเสาร์ปิดบ่ายโมง',
  },
  {
    id: 'r2', area: 'reading', level: 'A2', text: 'email',
    prompt: 'What is Ben going to do on Saturday?',
    options: ['Leave work early', 'Miss the party', 'Arrive after the party has started', 'Stay at home with his brother'], answer: 2,
    why: "Ben เขียนว่า I'll be about an hour late",
  },
  {
    id: 'r3', area: 'reading', level: 'A2', text: 'email',
    prompt: 'What does Ben want to know?',
    options: ['If he can bring another person', 'What time the party starts', 'Where Nok lives', 'Who is making the cake'], answer: 0,
    why: 'Is it all right if he comes too? คือถามว่าพาน้องชายหรือพี่ชายไปด้วยได้ไหม',
  },
  {
    id: 'r4', area: 'reading', level: 'B1', text: 'bakery',
    prompt: 'How did Marta deal with having too many orders?',
    options: ['She stopped taking new customers.', 'She moved to a larger kitchen.', 'She bought a second oven.', 'She shared the work with other people.'], answer: 3,
    why: 'She did neither แปลว่าไม่ได้เลือกทั้งสองทาง แต่ชวนเพื่อนบ้านสี่คนมาช่วยอบ',
  },
  {
    id: 'r5', area: 'reading', level: 'B1', text: 'bakery',
    prompt: 'What do we learn about the group today?',
    options: ['They have taken over the old bakery.', 'Baking is not their main work.', 'They sell their recipes.', 'They bake fewer loaves than before.'], answer: 1,
    why: 'none of them has given up their normal job คือทุกคนยังทำงานประจำอยู่',
  },
  {
    id: 'r6', area: 'reading', level: 'B2', text: 'office',
    prompt: 'What did the study find?',
    options: [
      'Open offices reduced the contact they were meant to encourage.',
      'Staff got less work done in open offices.',
      'Staff disliked wearing the recording devices.',
      'Emails were more useful than conversations.',
    ], answer: 0,
    why: 'found the opposite แล้วบอกว่าการคุยต่อหน้าลดลงมาก ตัวเลือกอื่นไม่มีในบทความ',
  },
  {
    id: 'r7', area: 'reading', level: 'B2', text: 'office',
    prompt: 'How do the researchers explain what people did?',
    options: ['They were sitting too far apart.', 'They had been told not to disturb others.', 'They were trying to protect their attention.', 'They had more work to do than before.'], answer: 2,
    why: 'people who feel constantly observed protect their attention in other ways',
  },
  {
    id: 'r8', area: 'reading', level: 'C1', text: 'maps',
    prompt: 'What point does the writer make about the surveyor?',
    options: [
      'Surveyors hide settlements on purpose.',
      'A good surveyor avoids making judgements.',
      'Footpaths matter more to map users than settlements.',
      'What is left out shapes how later users see the place.',
    ], answer: 3,
    why: 'คนที่ใช้แผนที่ทีหลัง inherit that judgement without seeing it ส่วน whether or not it was a conscious one บอกว่าอาจไม่ได้ตั้งใจ',
  },
  {
    id: 'r9', area: 'reading', level: 'C1', text: 'maps',
    prompt: "Why does the writer say that completeness 'deceives'?",
    options: [
      'Digital maps contain more errors than paper ones.',
      'A map that looks full gives no hint that anything is missing.',
      'Businesses pay to have false information shown.',
      'Users are confused by too much detail.',
    ], answer: 1,
    why: 'the omission of the rest is not announced ผู้ใช้จึงคิดว่าเห็นครบแล้ว',
  },
  {
    id: 'r10', area: 'reading', level: 'C2', text: 'memoir',
    prompt: 'What does the reviewer suggest about the minister?',
    options: [
      'He is cleverly hiding his part in the scandals.',
      'He regrets spending time on trivial matters.',
      'He was genuinely unaware of what was going on around him.',
      'He writes about politics better than about buildings.',
    ], answer: 2,
    why: 'ผู้วิจารณ์บอกว่าหนังสือไม่ได้หลบเลี่ยง เพราะ he noticed nothing else คือไม่รู้ตัวจริงๆ',
  },
];
