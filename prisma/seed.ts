import { PrismaService } from '../src/database/prisma.service';
import { addUtcCalendarDays, getStudyDateContext } from '../src/common/utils/timezone.util';
import { evaluateWritingSubmission } from '../src/common/utils/rubric-grader.util';
import { TestsService } from '../src/modules/tests/tests.service';
import type { CreateTestDto } from '../src/modules/tests/dto/tests.dto';
import { importContent } from './import-content';

const prisma = new PrismaService();
const tests = new TestsService(prisma);

async function upsertExam(dto: CreateTestDto) {
  const existing = await tests.findTestByIdOrSlug(dto.slug, true);
  if (existing) {
    return tests.replaceFullTest(existing.id, dto);
  }
  return tests.createFullTest(dto);
}

// ============================================================================
// ACADEMIC READING FULL MOCK TESTS (WITH PASSAGES, GROUPS, ANSWER KEYS & TEACH)
// ============================================================================

function buildAcademicReadingMock1(): CreateTestDto {
  return {
    slug: 'academic-reading-mock-1',
    title: 'IELTS Academic Reading Mock Test 1: Deep-Sea Bioluminescence, Mycelium Packaging & Chronobiology',
    description: 'Full 3-Passage Academic Reading mock exam with evidence-linked answer keys.',
    skill: 'reading',
    module: 'academic',
    moduleLabel: 'Academic',
    format: 'full_test',
    difficulty: 'medium',
    durationSeconds: 3600,
    isPremium: false,
    isPublished: true,
    sections: [
      {
        sectionNumber: 1,
        partKey: 'P1',
        title: 'Reading Passage 1',
        subtitle: 'Questions 1–5',
        durationSeconds: 1200,
        passages: [
          {
            passageOrder: 0,
            title: 'Bioluminescence in the Mesopelagic Zone',
            note: 'You should spend about 20 minutes on Questions 1–5, which are based on Reading Passage 1.',
            paragraphs: [
              {
                id: 'A',
                text: 'Between two hundred and one thousand metres beneath the ocean surface lies the mesopelagic twilight zone, where sunlight fades beyond human perception. Surveys conducted with low-light submersible cameras indicate that more than seventy-five percent of free-swimming organisms in this layer manufacture their own biological light through a chemical reaction between a substrate called luciferin and an oxidative enzyme known as luciferase.',
              },
              {
                id: 'B',
                text: 'Far from serving a single evolutionary role, marine bioluminescence fulfills distinct defensive and predatory functions. Many midwater squid and lanternfish possess ventral photophores along their undersides that emit faint blue light matching the intensity and wavelength of downwelling daylight. Known as counter-illumination, this camouflage erases the animal’s dark silhouette when viewed from below by upward-looking predators.',
              },
              {
                id: 'C',
                text: 'Whereas almost all marine bioluminescence falls within the blue-green spectrum—the wavelengths that travel farthest in seawater—a few dragonfish species of the genus Malacosteus produce far-red light beneath their eyes. Because rival organisms lack visual pigments sensitive to red wavelengths, Malacosteus can illuminate nearby crustaceans undetected, functioning like an invisible searchlight.',
              },
            ],
          },
        ],
        questionGroups: [
          {
            groupOrder: 0,
            kind: 'tfng',
            title: 'Questions 1–3',
            instruction: 'Do the following statements agree with the information given in Reading Passage 1? Choose TRUE, FALSE or NOT GIVEN.',
            choices: ['TRUE', 'FALSE', 'NOT GIVEN'],
            questions: [
              {
                questionNumber: 1,
                prompt: 'Over three-quarters of free-swimming creatures in the twilight zone generate their own light.',
                answer: 'TRUE',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 0,
                    quote: 'more than seventy-five percent of free-swimming organisms in this layer manufacture their own biological light',
                  },
                  how: 'Compare "over three-quarters" with "more than seventy-five percent" in Paragraph A.',
                  think: '75% equals three-quarters, and manufacture biological light matches generate their own light → TRUE.',
                },
              },
              {
                questionNumber: 2,
                prompt: 'Counter-illumination helps lanternfish attract mates from deeper ocean trenches.',
                answer: 'FALSE',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 1,
                    quote: 'Known as counter-illumination, this camouflage erases the animal’s dark silhouette when viewed from below by upward-looking predators.',
                  },
                  how: 'Locate counter-illumination in Paragraph B.',
                  think: 'It is used as camouflage to hide silhouettes from predators, not to attract mates → FALSE.',
                },
              },
              {
                questionNumber: 3,
                prompt: 'Dragonfish breed only once during their lifespan in the mesopelagic zone.',
                answer: 'NOT GIVEN',
                teach: {
                  evidence: null,
                  how: 'Scan Paragraph C where dragonfish (Malacosteus) are discussed.',
                  think: 'Paragraph C only discusses their far-red light hunting mechanism; breeding habits are never mentioned → NOT GIVEN.',
                },
              },
            ],
          },
          {
            groupOrder: 1,
            kind: 'input',
            title: 'Questions 4–5',
            instruction: 'Complete the sentences below. Choose ONE WORD ONLY from Reading Passage 1 for each answer.',
            questions: [
              {
                questionNumber: 4,
                prompt: 'Biological light in marine organisms is produced when luciferin reacts with an enzyme called ___.',
                answer: ['luciferase'],
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 0,
                    quote: 'an oxidative enzyme known as luciferase',
                  },
                  how: 'Look for "enzyme" near "luciferin" in Paragraph A.',
                  think: 'The oxidative enzyme is explicitly named luciferase.',
                },
              },
              {
                questionNumber: 5,
                prompt: 'Malacosteus uses far-red illumination to spot ___ without alerting other marine animals.',
                answer: ['crustaceans'],
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 2,
                    quote: 'Malacosteus can illuminate nearby crustaceans undetected',
                  },
                  how: 'Locate Malacosteus and far-red light in Paragraph C.',
                  think: 'The prey illuminated undetected are crustaceans.',
                },
              },
            ],
          },
        ],
      },
      {
        sectionNumber: 2,
        partKey: 'P2',
        title: 'Reading Passage 2',
        subtitle: 'Questions 6–10',
        durationSeconds: 1200,
        passages: [
          {
            passageOrder: 0,
            title: 'Mycelium Composites as Sustainable Packaging',
            paragraphs: [
              {
                id: 'A',
                text: 'Expanded polystyrene foam has dominated protective industrial packaging for half a century due to its low weight and shock absorption. However, because petroleum-derived foam resists microbial breakdown for centuries and occupies disproportionate landfill volume, materials engineers have turned to fungal mycelium—the branching root-like filaments of mushrooms—as a biodegradable substitute.',
              },
              {
                id: 'B',
                text: 'Manufacturing mycelium packaging requires minimal energy compared with polymer extrusion. Agricultural by-products such as hemp hurds, rice husks, or sawdust are sterilised, inoculated with fungal spores, and packed into moulds at room temperature. Over five to seven days, hyphal threads bind the loose fibres into a cohesive block before a brief kiln-drying stage halts further growth.',
              },
              {
                id: 'C',
                text: 'Commercial adoption faces practical hurdles nonetheless. Untreated mycelium foam absorbs ambient humidity far more readily than synthetic plastics, weakening compressive strength in tropical warehouses. Researchers are now experimenting with natural beeswax and chitosan coatings to improve moisture resistance without compromising home compostability.',
              },
            ],
          },
        ],
        questionGroups: [
          {
            groupOrder: 0,
            kind: 'match',
            title: 'Questions 6–8',
            instruction: 'Reading Passage 2 has three paragraphs, A–C. Choose the correct heading for each paragraph from the list of headings below.',
            list: [
              'i  Technical limitations and waterproofing research',
              'ii  A low-energy biological fabrication process',
              'iii  Environmental drawbacks of conventional foam packaging',
              'iv  Government bans on agricultural waste',
            ],
            options: ['i', 'ii', 'iii', 'iv'],
            questions: [
              {
                questionNumber: 6,
                prompt: 'Paragraph A',
                answer: 'iii',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 0,
                    quote: 'petroleum-derived foam resists microbial breakdown for centuries and occupies disproportionate landfill volume',
                  },
                  how: 'Summarise Paragraph A.',
                  think: 'Paragraph A explains why polystyrene is problematic in landfills, motivating fungal alternatives → iii.',
                },
              },
              {
                questionNumber: 7,
                prompt: 'Paragraph B',
                answer: 'ii',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 1,
                    quote: 'Manufacturing mycelium packaging requires minimal energy compared with polymer extrusion.',
                  },
                  how: 'Read the opening topic sentence of Paragraph B.',
                  think: 'Describes room-temperature moulding over 5–7 days + kiln drying → ii.',
                },
              },
              {
                questionNumber: 8,
                prompt: 'Paragraph C',
                answer: 'i',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 2,
                    quote: 'Untreated mycelium foam absorbs ambient humidity far more readily than synthetic plastics',
                  },
                  how: 'Identify the main obstacle and solution in Paragraph C.',
                  think: 'Humidity absorption weakens strength; beeswax/chitosan coatings are tested → i.',
                },
              },
            ],
          },
          {
            groupOrder: 1,
            kind: 'mcq',
            title: 'Questions 9–10',
            instruction: 'Choose the correct letter, A, B, C or D.',
            questions: [
              {
                questionNumber: 9,
                prompt: 'What is the purpose of the kiln-drying stage during mycelium production?',
                options: [
                  'To melt agricultural fibres into plastic polymers',
                  'To stop the fungus from continuing to grow',
                  'To add synthetic colouring to the packaging block',
                  'To accelerate spore germination inside warehouses',
                ],
                answer: 'B',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 1,
                    quote: 'a brief kiln-drying stage halts further growth',
                  },
                  how: 'Find "kiln-drying" at the end of Paragraph B.',
                  think: '"halts further growth" = stop the fungus from continuing to grow → B.',
                },
              },
              {
                questionNumber: 10,
                prompt: 'Why are researchers testing beeswax and chitosan on mycelium blocks?',
                options: [
                  'To reduce production time from seven days to two hours',
                  'To protect the material from moisture while keeping it compostable',
                  'To replace agricultural waste with marine shells entirely',
                  'To make the foam transparent for retail display',
                ],
                answer: 'B',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 2,
                    quote: 'improve moisture resistance without compromising home compostability',
                  },
                  how: 'Locate "beeswax and chitosan" in Paragraph C.',
                  think: 'Improves moisture resistance while preserving compostability → B.',
                },
              },
            ],
          },
        ],
      },
      {
        sectionNumber: 3,
        partKey: 'P3',
        title: 'Reading Passage 3',
        subtitle: 'Questions 11–15',
        durationSeconds: 1200,
        passages: [
          {
            passageOrder: 0,
            title: 'Circadian Medicine and Timed Drug Delivery',
            paragraphs: [
              {
                id: 'A',
                text: 'Nearly every mammalian cell contains molecular clock genes that oscillate on an approximately twenty-four-hour cycle, regulating hormone secretion, liver enzyme activity, and immune cell trafficking. Chronotherapy—the practice of aligning medical treatments with a patient’s biological clock—challenges the longstanding clinical habit of prescribing medications at arbitrary mealtime intervals.',
              },
              {
                id: 'B',
                text: 'Clinical trials in oncology and cardiology have demonstrated striking time-of-day effects. Short-acting cholesterol-lowering statins, for instance, prove markedly more effective when taken before bedtime because hepatic cholesterol synthesis peaks after midnight. Similarly, administering certain seasonal vaccines in the morning has yielded stronger antibody titres in older adults than afternoon appointments.',
              },
              {
                id: 'C',
                text: 'Widespread hospital implementation remains uneven, partly because shift workers and hospitalized patients exposed to continuous corridor lighting exhibit disrupted circadian phases. Rather than relying solely on wall-clock schedules, pharmacologists are developing rapid blood-transcriptome assays capable of pinpointing an individual’s internal biological time from a single droplet sample.',
              },
            ],
          },
        ],
        questionGroups: [
          {
            groupOrder: 0,
            kind: 'tfng',
            title: 'Questions 11–13',
            instruction: 'Do the following statements agree with the claims of the writer in Reading Passage 3? Choose YES, NO or NOT GIVEN.',
            choices: ['YES', 'NO', 'NOT GIVEN'],
            questions: [
              {
                questionNumber: 11,
                prompt: 'Prescribing drugs simply around standard mealtimes ignores the body’s internal molecular rhythms.',
                answer: 'YES',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 0,
                    quote: 'challenges the longstanding clinical habit of prescribing medications at arbitrary mealtime intervals',
                  },
                  how: 'Check chronotherapy definition in Paragraph A.',
                  think: 'Aligning with biological clocks challenges arbitrary mealtime intervals → YES.',
                },
              },
              {
                questionNumber: 12,
                prompt: 'Short-acting statins work best when taken immediately upon waking in the morning.',
                answer: 'NO',
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 1,
                    quote: 'Short-acting cholesterol-lowering statins, for instance, prove markedly more effective when taken before bedtime',
                  },
                  how: 'Find statins in Paragraph B.',
                  think: 'They are more effective before bedtime (since liver synthesis peaks after midnight), contradicting morning dosing → NO.',
                },
              },
              {
                questionNumber: 13,
                prompt: 'Blood-transcriptome assays have already become mandatory in all European emergency wards.',
                answer: 'NOT GIVEN',
                teach: {
                  evidence: null,
                  how: 'Check blood-transcriptome assays in Paragraph C.',
                  think: 'They are currently being developed by pharmacologists; no mandatory European ward policy is mentioned → NOT GIVEN.',
                },
              },
            ],
          },
          {
            groupOrder: 1,
            kind: 'input',
            title: 'Questions 14–15',
            instruction: 'Complete the summary below. Choose NO MORE THAN TWO WORDS from Reading Passage 3 for each answer.',
            questions: [
              {
                questionNumber: 14,
                prompt: 'Liver cholesterol production reaches its highest level past midnight, while morning vaccinations in elderly patients have generated higher ___ levels.',
                answer: ['antibody', 'antibody titres'],
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 1,
                    quote: 'yielded stronger antibody titres in older adults',
                  },
                  how: 'Look at the vaccine sentence in Paragraph B.',
                  think: 'Stronger antibody (or antibody titres) levels.',
                },
              },
              {
                questionNumber: 15,
                prompt: 'Hospital patients often suffer circadian disruption due to constant ___ in ward hallways.',
                answer: ['corridor lighting', 'lighting'],
                teach: {
                  evidence: {
                    text: 0,
                    paragraph: 2,
                    quote: 'hospitalized patients exposed to continuous corridor lighting exhibit disrupted circadian phases',
                  },
                  how: 'Locate hospitalized patients in Paragraph C.',
                  think: 'Continuous corridor lighting.',
                },
              },
            ],
          },
        ],
      },
    ],
  };
}

// ============================================================================
// WRITING TESTS (ACADEMIC & GENERAL TRAINING WITH COMPLETE ANSWER KEYS)
// ============================================================================

function buildAcademicWritingTests(): CreateTestDto[] {
  return [
    {
      slug: 'academic-writing-mock-1',
      title: 'IELTS Academic Writing Mock Test 1: European Renewable Electricity & Remote Work Cities',
      description: 'Full Academic Writing Task 1 (Bar Chart) and Task 2 (Discussion Essay) with Band 8.5 model answers.',
      skill: 'writing',
      module: 'academic',
      moduleLabel: 'Academic',
      format: 'full_test',
      difficulty: 'medium',
      durationSeconds: 3600,
      isPremium: false,
      isPublished: true,
      sections: [
        {
          sectionNumber: 1,
          partKey: 'T1',
          title: 'Academic Writing Task 1 (20 Minutes • Minimum 150 Words)',
          subtitle: 'Bar Chart Report',
          durationSeconds: 1200,
          content: {
            chartImageUrl: 'https://cdn.bandwise.local/charts/renewable-share-2010-2025.png',
            passageHtml:
              '<p>The bar chart illustrates the percentage of total electricity generated from renewable sources (solar, wind, and hydroelectric) across Norway, Denmark, Spain, and Poland in 2010 and 2025.</p><p>Summarise the information by selecting and reporting the main features, and make comparisons where relevant.</p>',
            chartDataSummary: {
              Norway: { '2010': 96, '2025': 98, dominant: 'Hydroelectric' },
              Denmark: { '2010': 32, '2025': 81, dominant: 'Wind' },
              Spain: { '2010': 33, '2025': 56, dominant: 'Wind & Solar' },
              Poland: { '2010': 7, '2025': 29, dominant: 'Wind & Solar' },
            },
          },
          answerKey: {
            minWords: 150,
            taskType: 'Academic Task 1 - Comparative Bar Chart',
            keyPoints: [
              'Overall upward trend in renewable electricity share across all four European countries between 2010 and 2025',
              'Norway maintained the highest proportion throughout the period (96% to 98%), overwhelmingly from hydropower',
              'Denmark recorded the most dramatic growth, surging from 32% in 2010 to 81% in 2025 driven by wind energy',
              'Poland started lowest at 7% in 2010 but quadrupled to 29% by 2025, while Spain rose steadily from 33% to 56%',
            ],
            sampleAnswer: `The bar chart compares the proportion of electricity produced from renewable energy across four European nations—Norway, Denmark, Spain, and Poland—in 2010 and 2025.

Overall, renewable electricity generation expanded in every country surveyed over the fifteen-year period. While Norway consistently led by a wide margin due to its established hydroelectric capacity, Denmark experienced the sharpest proportional surge, and Poland remained the lowest producer despite substantial relative growth.

In 2010, Norway already derived 96% of its power from renewables, edging up to 98% by 2025. By contrast, Denmark and Spain stood at almost identical baselines in 2010, at 32% and 33% respectively. Over the following fifteen years, however, Denmark’s renewable share more than doubled to reach 81%, largely propelled by offshore wind expansion, whereas Spain’s share climbed more moderately to 56% through combined solar and wind capacity.

Poland trailed the other three countries in both years. Nevertheless, its renewable output more than quadrupled from just 7% of total generation in 2010 to 29% in 2025, narrowing the gap with southern and western European peers.`,
          },
        },
        {
          sectionNumber: 2,
          partKey: 'T2',
          title: 'Academic Writing Task 2 (40 Minutes • Minimum 250 Words)',
          subtitle: 'Discussion & Opinion Essay',
          durationSeconds: 2400,
          content: {
            passageHtml:
              '<p>Some urban planners argue that remote working will permanently hollow out metropolitan city centres, while others believe cities will adapt into vibrant residential and cultural districts.</p><p>Discuss both these views and give your own opinion.</p>',
          },
          answerKey: {
            minWords: 250,
            taskType: 'Academic Task 2 - Discuss Both Views and Give Your Opinion',
            keyPoints: [
              'View 1: Reduced daily commuter footfall lowers demand for commercial office towers, transit, and weekday lunch retail',
              'View 2: Mixed-use conversion turns vacant offices into affordable housing, green spaces, and cultural venues',
              'Clear writer opinion explaining why adaptable zoning policies enable urban renewal rather than permanent decline',
            ],
            sampleAnswer: `The rapid normalisation of hybrid and remote work has sparked intense debate over the future of major city centres. While some analysts fear that declining commuter numbers will permanently weaken downtown economies, others contend that metropolises will successfully reinvent themselves around housing and culture. In my view, although monofunctional business districts face painful short-term disruption, adaptable cities are poised to become more liveable mixed-use communities.

Those who predict urban decline point primarily to the economics of daily commuting. For decades, central business districts relied on millions of office workers purchasing transport tickets, weekday lunches, and retail services. When corporations downsize commercial leases, vacancy rates climb and municipal tax revenues shrink, risking a downward spiral of shuttered cafés and underfunded public transit.

Conversely, optimists argue that cities have historically evolved through technological shifts, from industrialisation to digital commerce. Freeing central land from purely nine-to-five office towers creates an opportunity to convert underused buildings into apartments, neighbourhood clinics, studios, and galleries. In contrast to sterile financial zones that empty out every evening, residentially diverse centres sustain local businesses throughout the entire week.

In conclusion, remote work only threatens downtown districts that refuse to diversify beyond corporate office space. Provided municipal authorities reform rigid zoning rules to encourage housing and public amenities, metropolitan centres will not hollow out; instead, they will transform into healthier, more balanced cultural hubs.`,
          },
        },
      ],
    },
  ];
}

function buildGeneralTrainingWritingTests(): CreateTestDto[] {
  return [
    {
      slug: 'gt-writing-mock-1',
      title: 'IELTS General Training Writing Mock Test 1: Public Bus Service Letter & Household Food Waste',
      description: 'Full General Training Writing Task 1 (Formal Letter) and Task 2 (Problem/Solution Essay) with Band 8.5 answer keys.',
      skill: 'writing',
      module: 'general_training',
      moduleLabel: 'General Training',
      format: 'full_test',
      difficulty: 'medium',
      durationSeconds: 3600,
      isPremium: false,
      isPublished: true,
      sections: [
        {
          sectionNumber: 1,
          partKey: 'T1',
          title: 'General Training Writing Task 1 (20 Minutes • Minimum 150 Words)',
          subtitle: 'Formal Letter',
          durationSeconds: 1200,
          content: {
            passageHtml:
              '<p>Your local council has recently reduced evening bus services connecting your neighbourhood to the city centre. Write a letter to the Head of Public Transport. In your letter:</p><ul><li>describe which bus route has been affected and how often you use it</li><li>explain how the timetable reduction impacts residents in your area</li><li>suggest a practical alternative schedule that would meet community needs</li></ul><p>Begin your letter as follows: <strong>Dear Sir or Madam,</strong></p>',
          },
          answerKey: {
            minWords: 150,
            taskType: 'General Training Task 1 - Formal Letter',
            keyPoints: [
              'Formal salutation (Dear Sir or Madam) and matching sign-off (Yours faithfully)',
              'Identifies the specific bus route and personal commuting frequency',
              'Explains concrete negative impacts on shift workers, evening students, or elderly residents',
              'Proposes a realistic timetable compromise (e.g., hourly shuttle buses after 20:00)',
            ],
            sampleAnswer: `Dear Sir or Madam,

I am writing as a long-term resident of Meadowbrook Estate to express my concern regarding last month’s cuts to the Route 42 evening bus service between our suburb and Central Station. I rely on this route four evenings a week when returning from my shifts as a hospital laboratory technician.

Previously, buses departed every thirty minutes until 23:00; however, the final weekday departure has now been brought forward to 19:30. Consequently, healthcare staff, hospitality employees, and adult college students living in Meadowbrook are forced to pay expensive taxi fares or walk twenty-five minutes along an poorly lit arterial road from the nearest tram stop. Elderly residents without private cars have also become isolated from evening community events.

While I appreciate that passenger numbers are lower late at night, completely withdrawing evening coverage is disproportionate. I would urge the department to trial an hourly minibus service operating between 19:30 and 22:30, timed to connect directly with arriving commuter trains at Central Station.

Thank you for considering this request on behalf of Meadowbrook commuters.

Yours faithfully,
Pimchanok Srisuk`,
          },
        },
        {
          sectionNumber: 2,
          partKey: 'T2',
          title: 'General Training Writing Task 2 (40 Minutes • Minimum 250 Words)',
          subtitle: 'Causes & Solutions Essay',
          durationSeconds: 2400,
          content: {
            passageHtml:
              '<p>In many modern cities, households throw away large quantities of edible food every week.</p><p>Why is this happening, and what practical measures can families and supermarkets take to reduce food waste?</p>',
          },
          answerKey: {
            minWords: 250,
            taskType: 'General Training Task 2 - Causes and Solutions Essay',
            keyPoints: [
              'Causes: bulk promotional discounts ("buy one get one free"), confusing expiry labels, and busy urban schedules',
              'Supermarket solutions: sell imperfect produce singly, clarify "best before" vs "use by" dates, discount near-expiry items',
              'Household solutions: weekly meal planning, freezing leftovers, and portion control',
            ],
            sampleAnswer: `Across many urban centres, vast amounts of perfectly edible food end up in domestic rubbish bins each week. This wasteful trend stems largely from retail marketing tactics and hectic city lifestyles, yet both supermarkets and individual households can adopt straightforward habits to curb it.

A primary driver of domestic food waste is aggressive supermarket promotion. Multi-buy discounts frequently persuade shoppers to purchase perishable fruit, dairy, and bakery items in quantities far exceeding their weekly needs. Furthermore, long working hours leave urban families too fatigued to cook planned dinners, causing fresh ingredients to spoil at the back of refrigerators. Confusion over conservative "best before" labels also prompts cautious consumers to discard safe items prematurely.

Supermarkets can play a decisive role in reversing this pattern. Rather than bundling fresh produce in oversized plastic packs, retailers should price loose vegetables competitively by weight and introduce clear dynamic discounts on items approaching their sell-by dates. Standardising packaging labels so shoppers distinguish quality guidance from strict food-safety deadlines would likewise prevent unnecessary disposal.

At home, families can cut waste substantially through simple weekly meal planning. Checking refrigerator contents before shopping, writing a focused grocery list, and batch-freezing surplus portions ensure ingredients are consumed in time.

In conclusion, urban household food waste is fuelled by bulk retail incentives and unplanned schedules. By reforming supermarket packaging promotions and practising disciplined meal preparation at home, communities can lower both grocery bills and environmental harm.`,
          },
        },
      ],
    },
  ];
}

// ============================================================================
// LISTENING TESTS (ACADEMIC & GENERAL TRAINING WITH TRANSCRIPTS & ANSWER KEYS)
// ============================================================================

function buildListeningTests(): CreateTestDto[] {
  return [
    {
      slug: 'academic-listening-mock-1',
      title: 'IELTS Academic Listening Mock Test 1: Campus Residence, Field Orientation & Marine Archaeology',
      description: '4-Part IELTS Academic Listening exam with transcripts and full accepted answer keys.',
      skill: 'listening',
      module: 'academic',
      moduleLabel: 'Academic',
      format: 'full_test',
      difficulty: 'medium',
      durationSeconds: 1800,
      isPremium: false,
      isPublished: true,
      sections: [
        {
          sectionNumber: 1,
          partKey: 'L1',
          title: 'Part 1: University Hall of Residence Booking Enquiry',
          subtitle: 'Questions 1–3',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/academic-listening-1-part1.mp3',
          transcript:
            'Officer: Good morning, Northgate Accommodation Office. Student: Hi, I would like to reserve a quiet studio room in Cedar Court starting on 14 September. My dietary preference for the meal plan is vegetarian, and my current mailing postcode is NW5 2TR.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 1–3',
              instruction: 'Complete the booking form below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
              questions: [
                {
                  questionNumber: 1,
                  questionType: 'Form Completion',
                  prompt: 'Preferred residence hall: ___ Court',
                  answerKey: { accepted: ['Cedar'] },
                  explanation: 'The student requests a studio room in Cedar Court.',
                },
                {
                  questionNumber: 2,
                  questionType: 'Form Completion',
                  prompt: 'Catering dietary requirement: ___',
                  answerKey: { accepted: ['vegetarian'] },
                  explanation: 'The student specifies a vegetarian meal plan.',
                },
                {
                  questionNumber: 3,
                  questionType: 'Form Completion',
                  prompt: 'Current mailing postcode: ___',
                  answerKey: { accepted: ['NW5 2TR'] },
                  explanation: 'The student states postcode NW5 2TR.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 2,
          partKey: 'L2',
          title: 'Part 2: Botanical Research Station Safety Briefing',
          subtitle: 'Questions 4–5',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/academic-listening-1-part2.mp3',
          transcript:
            'Director: Welcome to the wetland reserve. Visitors must stay on the raised timber boardwalks at all times to avoid compacting rare orchid roots. Waterproof boots can be borrowed free of charge from the visitor barn beside the east gate.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'mcq',
              title: 'Questions 4–5',
              instruction: 'Choose the correct letter, A, B or C.',
              questions: [
                {
                  questionNumber: 4,
                  questionType: 'Multiple choice',
                  prompt: 'Why must visitors remain on the raised timber boardwalks?',
                  options: [
                    'To avoid disturbing nesting waterbirds',
                    'To prevent soil compaction around rare orchid roots',
                    'To keep away from deep tidal channels',
                  ],
                  answerKey: { accepted: ['B'] },
                  explanation: 'The director explains visitors must avoid compacting rare orchid roots.',
                },
                {
                  questionNumber: 5,
                  questionType: 'Multiple choice',
                  prompt: 'Where can visitors borrow waterproof boots at no cost?',
                  options: [
                    'At the visitor barn near the east gate',
                    'Inside the main greenhouse reception',
                    'At the railway shuttle stop',
                  ],
                  answerKey: { accepted: ['A'] },
                  explanation: 'Waterproof boots are lent free of charge from the visitor barn beside the east gate.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 3,
          partKey: 'L3',
          title: 'Part 3: Tutorial on Microplastic Filtration Data',
          subtitle: 'Questions 6–7',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/academic-listening-1-part3.mp3',
          transcript:
            'Tutor: How did your estuary sampling go, Liam? Liam: We collected forty-eight water samples, Dr Patel, though we had to discard the first batch because plastic bottle caps contaminated the control jars. Switching to glass vials solved the background noise completely.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 6–7',
              instruction: 'Complete the notes below. Write ONE WORD AND/OR A NUMBER for each answer.',
              questions: [
                {
                  questionNumber: 6,
                  questionType: 'Note Completion',
                  prompt: 'Total number of estuary water samples collected: ___',
                  answerKey: { accepted: ['48', 'forty-eight'] },
                  explanation: 'Liam reports collecting forty-eight water samples.',
                },
                {
                  questionNumber: 7,
                  questionType: 'Note Completion',
                  prompt: 'Team eliminated sample contamination by switching to ___ vials.',
                  answerKey: { accepted: ['glass'] },
                  explanation: 'Switching to glass vials solved the contamination issue.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 4,
          partKey: 'L4',
          title: 'Part 4: Lecture on Bronze Age Shipwreck Timber Preservation',
          subtitle: 'Questions 8–10',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/academic-listening-1-part4.mp3',
          transcript:
            'Lecturer: When waterlogged oak timbers are raised into open air, degraded cell walls collapse rapidly unless immersed in polyethylene glycol wax baths. Conservationists then use freeze-drying chambers to remove residual ice crystals without shrinkage.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 8–10',
              instruction: 'Complete the lecture summary below. Write ONE WORD ONLY for each answer.',
              questions: [
                {
                  questionNumber: 8,
                  questionType: 'Summary / notes completion',
                  prompt: 'Primary type of wood recovered from the ancient hull: ___',
                  answerKey: { accepted: ['oak'] },
                  explanation: 'The lecturer specifies waterlogged oak timbers.',
                },
                {
                  questionNumber: 9,
                  questionType: 'Summary / notes completion',
                  prompt: 'Timbers are soaked in chemical ___ baths to stabilise weakened cell walls.',
                  answerKey: { accepted: ['wax'] },
                  explanation: 'Immersed in polyethylene glycol wax baths.',
                },
                {
                  questionNumber: 10,
                  questionType: 'Summary / notes completion',
                  prompt: 'Freeze-drying prevents ___ when remaining ice crystals are extracted.',
                  answerKey: { accepted: ['shrinkage'] },
                  explanation: 'Removes residual ice crystals without shrinkage.',
                },
              ],
            },
          ],
        },
      ],
    },
    {
      slug: 'gt-listening-mock-1',
      title: 'IELTS General Training Listening Mock Test 1: Community Sports Club, Library Tour & Rainwater Systems',
      description: '4-Part General Training Listening practice exam with transcripts and answer keys.',
      skill: 'listening',
      module: 'general_training',
      moduleLabel: 'General Training',
      format: 'full_test',
      difficulty: 'easy',
      durationSeconds: 1800,
      isPremium: false,
      isPublished: true,
      sections: [
        {
          sectionNumber: 1,
          partKey: 'L1',
          title: 'Part 1: Lakeside Badminton Club Membership Call',
          subtitle: 'Questions 1–3',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/gt-listening-1-part1.mp3',
          transcript:
            'Receptionist: Lakeside Sports Club. Caller: Hello, I’d like to join the Thursday evening badminton social league. My surname is Henderson—H-E-N-D-E-R-S-O-N—and I prefer paying the quarterly fee of £65 by direct debit.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 1–3',
              instruction: 'Complete the registration notes. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
              questions: [
                {
                  questionNumber: 1,
                  questionType: 'Form Completion',
                  prompt: 'Evening session selected: ___',
                  answerKey: { accepted: ['Thursday', 'Thursdays'] },
                  explanation: 'Caller asks to join the Thursday evening league.',
                },
                {
                  questionNumber: 2,
                  questionType: 'Form Completion',
                  prompt: 'Applicant surname: ___',
                  answerKey: { accepted: ['Henderson'] },
                  explanation: 'Spelled out H-E-N-D-E-R-S-O-N.',
                },
                {
                  questionNumber: 3,
                  questionType: 'Form Completion',
                  prompt: 'Quarterly membership fee: £___',
                  answerKey: { accepted: ['65', '£65'] },
                  explanation: 'Quarterly fee of £65.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 2,
          partKey: 'L2',
          title: 'Part 2: Renovated Town Library Orientation',
          subtitle: 'Questions 4–5',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/gt-listening-1-part2.mp3',
          transcript:
            'Librarian: Following our six-month refurbishment, the quiet study pods have moved to the second floor overlooking the courtyard, while 3D printers and sewing machines are now available in the basement Makerspace every Saturday.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'mcq',
              title: 'Questions 4–5',
              instruction: 'Choose the correct letter, A, B or C.',
              questions: [
                {
                  questionNumber: 4,
                  questionType: 'Multiple choice',
                  prompt: 'Where are the quiet study pods located after the refurbishment?',
                  options: [
                    'In the basement next to the café',
                    'On the second floor overlooking the courtyard',
                    'Beside the ground-floor return desk',
                  ],
                  answerKey: { accepted: ['B'] },
                  explanation: 'Moved to the second floor overlooking the courtyard.',
                },
                {
                  questionNumber: 5,
                  questionType: 'Multiple choice',
                  prompt: 'On which day can members use equipment in the basement Makerspace?',
                  options: ['Mondays', 'Wednesdays', 'Saturdays'],
                  answerKey: { accepted: ['C'] },
                  explanation: 'Available in the basement Makerspace every Saturday.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 3,
          partKey: 'L3',
          title: 'Part 3: Workplace First-Aid Training Review',
          subtitle: 'Questions 6–7',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/gt-listening-1-part3.mp3',
          transcript:
            'Supervisor: Did you find the first-aid workshop practical, Maya? Maya: Definitely. Practicing defibrillator placement on mannequins boosted everyone’s confidence, although the afternoon module on chemical burns felt too rushed.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 6–7',
              instruction: 'Complete the sentences below. Write NO MORE THAN TWO WORDS for each answer.',
              questions: [
                {
                  questionNumber: 6,
                  questionType: 'Sentence completion',
                  prompt: 'Hands-on practice with ___ placement made trainees feel much more confident.',
                  answerKey: { accepted: ['defibrillator'] },
                  explanation: 'Practicing defibrillator placement boosted confidence.',
                },
                {
                  questionNumber: 7,
                  questionType: 'Sentence completion',
                  prompt: 'Maya felt the afternoon session covering ___ was too short.',
                  answerKey: { accepted: ['chemical burns', 'burns'] },
                  explanation: 'The module on chemical burns felt too rushed.',
                },
              ],
            },
          ],
        },
        {
          sectionNumber: 4,
          partKey: 'L4',
          title: 'Part 4: Public Talk on Domestic Rainwater Harvesting',
          subtitle: 'Questions 8–10',
          durationSeconds: 450,
          audioUrl: 'https://cdn.bandwise.local/audio/gt-listening-1-part4.mp3',
          transcript:
            'Speaker: Installing a mesh leaf filter at the top of downpipes keeps organic debris out of underground storage cisterns. Homeowners can cut summer mains water consumption by up to forty percent simply by routing harvested rainwater to garden irrigation and toilet cisterns.',
          questionGroups: [
            {
              groupOrder: 0,
              kind: 'input',
              title: 'Questions 8–10',
              instruction: 'Complete the notes below. Write NO MORE THAN TWO WORDS AND/OR A NUMBER for each answer.',
              questions: [
                {
                  questionNumber: 8,
                  questionType: 'Note Completion',
                  prompt: 'A mesh ___ at the downpipe entrance blocks leaves and debris.',
                  answerKey: { accepted: ['leaf filter', 'filter'] },
                  explanation: 'Installing a mesh leaf filter at the top of downpipes.',
                },
                {
                  questionNumber: 9,
                  questionType: 'Note Completion',
                  prompt: 'Water is stored in underground ___ to prevent algae growth from sunlight.',
                  answerKey: { accepted: ['storage cisterns', 'cisterns'] },
                  explanation: 'Kept inside underground storage cisterns.',
                },
                {
                  questionNumber: 10,
                  questionType: 'Note Completion',
                  prompt: 'Summer municipal water usage can drop by up to ___ percent.',
                  answerKey: { accepted: ['40', 'forty', '40%'] },
                  explanation: 'Cut summer mains water consumption by up to forty percent.',
                },
              ],
            },
          ],
        },
      ],
    },
  ];
}

async function main() {
  console.info('[Seed] Starting comprehensive Bandwise IELTS database seed...');

  // ---------------------------------------------------------------------------
  // 1. PLANS
  // ---------------------------------------------------------------------------
  const freePlan = await prisma.plan.upsert({
    where: { code: 'free' },
    update: {
      name: 'Bandwise Free',
      priceSatang: 0,
      currency: 'THB',
      billingInterval: null,
      entitlements: {
        premiumTests: false,
        monthlyAiCredits: 3,
        monthlyStreakFreezes: 1,
      },
      isActive: true,
    },
    create: {
      code: 'free',
      name: 'Bandwise Free',
      priceSatang: 0,
      currency: 'THB',
      billingInterval: null,
      entitlements: {
        premiumTests: false,
        monthlyAiCredits: 3,
        monthlyStreakFreezes: 1,
      },
      isActive: true,
    },
  });

  const proMonthlyPlan = await prisma.plan.upsert({
    where: { code: 'pro_monthly' },
    update: {
      name: 'Bandwise Pro Monthly',
      priceSatang: 39000,
      currency: 'THB',
      billingInterval: 'month',
      entitlements: {
        premiumTests: true,
        monthlyAiCredits: 30,
        monthlyStreakFreezes: 3,
        adaptiveStudyPlan: true,
      },
      providerPriceIds: {
        stripe: 'price_bandwise_pro_monthly_thb',
        omise: 'plan_bandwise_pro_monthly',
      },
      isActive: true,
    },
    create: {
      code: 'pro_monthly',
      name: 'Bandwise Pro Monthly',
      priceSatang: 39000,
      currency: 'THB',
      billingInterval: 'month',
      entitlements: {
        premiumTests: true,
        monthlyAiCredits: 30,
        monthlyStreakFreezes: 3,
        adaptiveStudyPlan: true,
      },
      providerPriceIds: {
        stripe: 'price_bandwise_pro_monthly_thb',
        omise: 'plan_bandwise_pro_monthly',
      },
      isActive: true,
    },
  });

  await prisma.plan.upsert({
    where: { code: 'credits_15_pack' },
    update: {
      name: '15 AI Grading Credits Top-Up',
      priceSatang: 19900,
      currency: 'THB',
      billingInterval: 'one_time',
      entitlements: { creditDelta: 15 },
      providerPriceIds: { stripe: 'price_bandwise_credits_15_thb' },
      isActive: true,
    },
    create: {
      code: 'credits_15_pack',
      name: '15 AI Grading Credits Top-Up',
      priceSatang: 19900,
      currency: 'THB',
      billingInterval: 'one_time',
      entitlements: { creditDelta: 15 },
      providerPriceIds: { stripe: 'price_bandwise_credits_15_thb' },
      isActive: true,
    },
  });

  // ---------------------------------------------------------------------------
  // 2. USERS (Admin + Demo Pro Student + Demo Free Student)
  // ---------------------------------------------------------------------------
  const defaultPasswordHash = await Bun.password.hash('Bandwise123!', {
    algorithm: 'argon2id',
  });
  const dateCtx = getStudyDateContext('Asia/Bangkok');

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@bandwise.app' },
    update: {
      firstName: 'Somchai',
      lastName: 'Admin',
      name: 'Somchai Admin',
      country: 'Thailand',
      phone: '+66810000001',
      passwordHash: defaultPasswordHash,
      role: 'admin',
    },
    create: {
      email: 'admin@bandwise.app',
      firstName: 'Somchai',
      lastName: 'Admin',
      name: 'Somchai Admin',
      country: 'Thailand',
      phone: '+66810000001',
      passwordHash: defaultPasswordHash,
      role: 'admin',
    },
  });

  await prisma.userProfile.upsert({
    where: { userId: adminUser.id },
    update: {
      testModule: 'academic',
      targetBand: 8.5,
      timezone: 'Asia/Bangkok',
      aiCreditsBalance: 999,
    },
    create: {
      userId: adminUser.id,
      testModule: 'academic',
      targetBand: 8.5,
      timezone: 'Asia/Bangkok',
      aiCreditsBalance: 999,
    },
  });

  const demoUser = await prisma.user.upsert({
    where: { email: 'demo@bandwise.app' },
    update: {
      firstName: 'Napat',
      lastName: 'Wattana',
      name: 'Napat Wattana',
      country: 'Thailand',
      phone: '+66812345678',
      passwordHash: defaultPasswordHash,
      role: 'student',
    },
    create: {
      email: 'demo@bandwise.app',
      firstName: 'Napat',
      lastName: 'Wattana',
      name: 'Napat Wattana',
      country: 'Thailand',
      phone: '+66812345678',
      passwordHash: defaultPasswordHash,
      role: 'student',
    },
  });

  await prisma.userProfile.upsert({
    where: { userId: demoUser.id },
    update: {
      testModule: 'academic',
      targetBand: 7.5,
      examDate: addUtcCalendarDays(dateCtx.today, 45),
      timezone: 'Asia/Bangkok',
      aiCreditsBalance: 12,
      streakFreezeCount: 2,
      currentStreak: 4,
      longestStreak: 9,
      lastStudyDate: dateCtx.yesterday,
      totalStudySeconds: 14_400,
    },
    create: {
      userId: demoUser.id,
      testModule: 'academic',
      targetBand: 7.5,
      examDate: addUtcCalendarDays(dateCtx.today, 45),
      timezone: 'Asia/Bangkok',
      aiCreditsBalance: 12,
      streakFreezeCount: 2,
      currentStreak: 4,
      longestStreak: 9,
      lastStudyDate: dateCtx.yesterday,
      totalStudySeconds: 14_400,
    },
  });

  await prisma.subscription.upsert({
    where: { providerSubscriptionId: 'sub_demo_bandwise_pro_001' },
    update: {
      planId: proMonthlyPlan.id,
      status: 'active',
      currentPeriodStart: addUtcCalendarDays(dateCtx.today, -10),
      currentPeriodEnd: addUtcCalendarDays(dateCtx.today, 20),
    },
    create: {
      userId: demoUser.id,
      planId: proMonthlyPlan.id,
      provider: 'stripe',
      providerCustomerId: 'cus_demo_bandwise_001',
      providerSubscriptionId: 'sub_demo_bandwise_pro_001',
      status: 'active',
      currentPeriodStart: addUtcCalendarDays(dateCtx.today, -10),
      currentPeriodEnd: addUtcCalendarDays(dateCtx.today, 20),
    },
  });

  const freeStudent = await prisma.user.upsert({
    where: { email: 'student@bandwise.app' },
    update: {
      firstName: 'Pimchanok',
      lastName: 'Srisuk',
      name: 'Pimchanok Srisuk',
      country: 'Thailand',
      phone: '+66898765432',
      passwordHash: defaultPasswordHash,
      role: 'student',
    },
    create: {
      email: 'student@bandwise.app',
      firstName: 'Pimchanok',
      lastName: 'Srisuk',
      name: 'Pimchanok Srisuk',
      country: 'Thailand',
      phone: '+66898765432',
      passwordHash: defaultPasswordHash,
      role: 'student',
    },
  });

  await prisma.userProfile.upsert({
    where: { userId: freeStudent.id },
    update: {
      testModule: 'general_training',
      targetBand: 6.5,
      timezone: 'Asia/Bangkok',
    },
    create: {
      userId: freeStudent.id,
      testModule: 'general_training',
      targetBand: 6.5,
      timezone: 'Asia/Bangkok',
      aiCreditsBalance: 3,
      streakFreezeCount: 1,
    },
  });

  // ---------------------------------------------------------------------------
  // 3. IMPORT ALL CONTENT FILES (prisma/data)
  // ---------------------------------------------------------------------------
  for (const [skill, summary] of Object.entries(await importContent(prisma))) {
    const total = Object.values(summary).flat().length;
    console.info(`  • ${skill} from prisma/data/${skill}: ${summary.created.length} created, ${total} total`);
  }

  // ---------------------------------------------------------------------------
  // 4. SEED ACADEMIC READING, WRITING (ACADEMIC & GT), AND LISTENING (ACADEMIC & GT)
  // ---------------------------------------------------------------------------
  const academicReading1 = await upsertExam(buildAcademicReadingMock1());
  console.info(`  • Seeded Academic Reading: ${academicReading1.slug} (${academicReading1.totalQuestions} questions)`);

  const academicWritingTests = [];
  for (const dto of buildAcademicWritingTests()) {
    const saved = await upsertExam(dto);
    academicWritingTests.push(saved);
    console.info(`  • Seeded Academic Writing: ${saved.slug}`);
  }

  const gtWritingTests = [];
  for (const dto of buildGeneralTrainingWritingTests()) {
    const saved = await upsertExam(dto);
    gtWritingTests.push(saved);
    console.info(`  • Seeded General Training Writing: ${saved.slug}`);
  }

  const listeningTests = [];
  for (const dto of buildListeningTests()) {
    const saved = await upsertExam(dto);
    listeningTests.push(saved);
    console.info(`  • Seeded Listening (${saved.module}): ${saved.slug} (${saved.totalQuestions} questions)`);
  }

  // Schema-ready Speaking test
  await upsertExam({
    slug: 'speaking-mock-1-urban-life',
    title: 'IELTS Speaking Mock Test 1: Neighbourhoods, Public Architecture & Sustainable Cities',
    skill: 'speaking',
    module: 'both',
    format: 'full_test',
    difficulty: 'medium',
    durationSeconds: 900,
    isPremium: false,
    isPublished: true,
    sections: [
      {
        sectionNumber: 1,
        partKey: 'SP1',
        title: 'Part 1: Introduction & Interview (Local Neighbourhood)',
        durationSeconds: 240,
        content: {
          passageHtml:
            '<p>1. What do you enjoy most about living in your current neighbourhood?<br/>2. Have public parks or cafés in your area changed much in recent years?</p>',
        },
        answerKey: {
          sampleAnswer:
            'I particularly appreciate how walkable my neighbourhood is, with shaded footpaths connecting local cafés directly to the skytrain station.',
        },
      },
      {
        sectionNumber: 2,
        partKey: 'SP2',
        title: 'Part 2: Individual Long Turn (Cue Card)',
        durationSeconds: 240,
        content: {
          passageHtml: '<p>Describe a public space or building in a city that impressed you.</p>',
          cueCardBullets: [
            'Where this place is located',
            'When and why you visited it',
            'What architectural or design features stood out',
            'And explain why this public space left a lasting impression on you',
          ],
        },
        answerKey: {
          sampleAnswer:
            'One urban landmark that genuinely impressed me is the terraced rooftop park atop Chulalongkorn Centenary Park in Bangkok...',
        },
      },
      {
        sectionNumber: 3,
        partKey: 'SP3',
        title: 'Part 3: Two-Way Discussion (Sustainable Cities)',
        durationSeconds: 300,
        content: {
          passageHtml:
            '<p>1. How can municipal governments balance affordable housing density with green public space?</p>',
        },
        answerKey: {
          sampleAnswer:
            'Municipalities can mandate vertical greening and pocket parks alongside transit-oriented mid-rise apartments.',
        },
      },
    ],
  });

  // ---------------------------------------------------------------------------
  // 5. SEED DEMO USER ATTEMPTS, SCORE PLANNING, MISTAKE BANK & VOCABULARY
  // ---------------------------------------------------------------------------
  await prisma.testAttempt.deleteMany({ where: { userId: demoUser.id } });

  // Graded Academic Reading Attempt
  const arQuestions = academicReading1.sections.flatMap((s) => s.questions);
  const arAttempt = await prisma.testAttempt.create({
    data: {
      userId: demoUser.id,
      testId: academicReading1.id,
      selectedParts: [0, 1, 2],
      skill: 'reading',
      attemptNumber: 1,
      status: 'graded',
      isTimed: true,
      timeSpentSeconds: 2850,
      remainingSeconds: 750,
      totalQuestions: arQuestions.length,
      answeredCount: arQuestions.length,
      correctCount: 12,
      bandScore: 7.5,
      resultBreakdown: {
        score: 12,
        max: arQuestions.length,
        percentage: 80,
        estimatedBand: 7.5,
        usedMs: 2_850_000,
      },
      startedAt: new Date(Date.now() - 86_400_000 * 2),
      submittedAt: new Date(Date.now() - 86_400_000 * 2 + 2_850_000),
    },
  });

  for (const [idx, q] of arQuestions.entries()) {
    const key = q.answerKey as { accepted: string[] };
    const isMistake = idx === 1 || idx === 6 || idx === 11;
    const userAnswer = isMistake ? 'NOT GIVEN' : (key.accepted[0] ?? '');

    await prisma.attemptAnswer.create({
      data: {
        attemptId: arAttempt.id,
        questionId: q.id,
        userAnswer,
        isFlagged: isMistake,
        isCorrect: !isMistake,
      },
    });

    if (isMistake) {
      await prisma.mistakeEntry.upsert({
        where: {
          userId_questionId: {
            userId: demoUser.id,
            questionId: q.id,
          },
        },
        update: {
          lastAttemptId: arAttempt.id,
          lastUserAnswer: userAnswer,
          status: 'unreviewed',
        },
        create: {
          userId: demoUser.id,
          questionId: q.id,
          lastAttemptId: arAttempt.id,
          skill: 'reading',
          questionType: q.questionType,
          wrongCount: 1,
          lastUserAnswer: userAnswer,
          userNote: 'Review paragraph evidence carefully before selecting NOT GIVEN.',
          status: 'unreviewed',
        },
      });
    }
  }

  // Graded Academic Listening Attempt
  const acListening = listeningTests[0]!;
  const listenQuestions = acListening.sections.flatMap((s) => s.questions);
  const listenAttempt = await prisma.testAttempt.create({
    data: {
      userId: demoUser.id,
      testId: acListening.id,
      selectedParts: [0, 1, 2, 3],
      skill: 'listening',
      attemptNumber: 1,
      status: 'graded',
      isTimed: true,
      timeSpentSeconds: 1520,
      remainingSeconds: 280,
      totalQuestions: listenQuestions.length,
      answeredCount: listenQuestions.length,
      correctCount: 8,
      bandScore: 7.5,
      resultBreakdown: {
        score: 8,
        max: listenQuestions.length,
        percentage: 80,
        estimatedBand: 7.5,
        usedMs: 1_520_000,
      },
      startedAt: new Date(Date.now() - 86_400_000),
      submittedAt: new Date(Date.now() - 86_400_000 + 1_520_000),
    },
  });

  for (const [idx, q] of listenQuestions.entries()) {
    const key = q.answerKey as { accepted: string[] };
    const isCorrect = idx < 8;
    await prisma.attemptAnswer.create({
      data: {
        attemptId: listenAttempt.id,
        questionId: q.id,
        userAnswer: isCorrect ? (key.accepted[0] ?? '') : 'pine',
        isCorrect,
      },
    });
  }

  // Graded Academic Writing Attempt
  const acWriting = academicWritingTests[0]!;
  const writingAttempt = await prisma.testAttempt.create({
    data: {
      userId: demoUser.id,
      testId: acWriting.id,
      selectedParts: [0, 1],
      skill: 'writing',
      attemptNumber: 1,
      status: 'graded',
      isTimed: true,
      timeSpentSeconds: 3400,
      remainingSeconds: 200,
      totalQuestions: 2,
      answeredCount: 2,
      bandScore: 6.5,
      startedAt: new Date(Date.now() - 43_200_000),
      submittedAt: new Date(Date.now() - 39_800_000),
    },
  });

  for (const sec of acWriting.sections) {
    const sampleStudentEssay =
      sec.sectionNumber === 1
        ? 'The bar chart compares renewable electricity percentages across Norway, Denmark, Spain, and Poland in 2010 and 2025. Overall, renewable generation increased in every country. Norway remained highest at 96% to 98% due to hydropower, whereas Denmark surged dramatically from 32% to 81% through wind energy. Meanwhile, Spain climbed steadily to 56%, and Poland grew from 7% to 29%.'
        : 'Remote working has transformed modern cities. Some people think downtown office areas will decline permanently because fewer commuters buy lunch and transport tickets. However, others argue that vacant towers can be converted into apartments, cultural spaces, and parks. In my opinion, cities that adapt their zoning laws will become more vibrant and liveable than before.';
    const evaluated = evaluateWritingSubmission({
      essayText: sampleStudentEssay,
      sectionNumber: sec.sectionNumber,
      sectionAnswerKey: sec.answerKey,
    });
    await prisma.attemptSubmission.create({
      data: {
        attemptId: writingAttempt.id,
        sectionId: sec.id,
        essayText: sampleStudentEssay,
        wordCount: evaluated.wordCount,
        rubricScores: evaluated.rubricScores,
        aiFeedback: evaluated.feedback,
        aiModel: evaluated.model,
        gradedAt: new Date(),
      },
    });
  }

  // Active Score Plan (StudyGoal) for demoUser
  await prisma.studyGoal.updateMany({
    where: { userId: demoUser.id },
    data: { isActive: false },
  });

  const activeGoal = await prisma.studyGoal.create({
    data: {
      userId: demoUser.id,
      testModule: 'academic',
      targetOverallBand: 7.5,
      targetReadingBand: 8.0,
      targetListeningBand: 8.0,
      targetWritingBand: 7.0,
      targetSpeakingBand: 7.0,
      examDate: addUtcCalendarDays(dateCtx.today, 45),
      dailyTargetMinutes: 45,
      weeklyTargetTasks: 6,
      preferredStudyDays: [1, 2, 3, 4, 5, 6],
      notes: 'Target Band 7.5 for MSc admission in UK',
      isActive: true,
    },
  });

  await prisma.studyPlanTask.deleteMany({ where: { userId: demoUser.id } });
  await prisma.studyPlanTask.createMany({
    data: [
      {
        userId: demoUser.id,
        goalId: activeGoal.id,
        scheduledDate: dateCtx.today,
        title: `Practice Reading: ${academicReading1.title}`,
        taskType: 'mock_test',
        skill: 'reading',
        targetTestId: academicReading1.id,
        estimatedMinutes: 60,
        status: 'pending',
      },
      {
        userId: demoUser.id,
        goalId: activeGoal.id,
        scheduledDate: dateCtx.today,
        title: 'Review Unreviewed Reading Mistakes',
        taskType: 'review_mistakes',
        skill: 'reading',
        estimatedMinutes: 20,
        status: 'pending',
      },
      {
        userId: demoUser.id,
        goalId: activeGoal.id,
        scheduledDate: addUtcCalendarDays(dateCtx.today, 1),
        title: `Writing Practice: ${acWriting.title}`,
        taskType: 'mock_test',
        skill: 'writing',
        targetTestId: acWriting.id,
        estimatedMinutes: 60,
        status: 'pending',
      },
    ],
  });

  for (let offset = -4; offset <= -1; offset++) {
    const logDate = addUtcCalendarDays(dateCtx.today, offset);
    await prisma.dailyStudyLog.upsert({
      where: {
        userId_studyDate: {
          userId: demoUser.id,
          studyDate: logDate,
        },
      },
      update: {
        targetMinutesSnapshot: 45,
        studySeconds: 3100,
        tasksCompleted: 2,
        attemptsCompleted: 1,
        isGoalMet: true,
      },
      create: {
        userId: demoUser.id,
        studyDate: logDate,
        targetMinutesSnapshot: 45,
        studySeconds: 3100,
        tasksCompleted: 2,
        attemptsCompleted: 1,
        checkInCount: 2,
        isGoalMet: true,
      },
    });
  }

  // Vocabulary Vault
  const vocabSeed = [
    {
      word: 'bioluminescence',
      partOfSpeech: 'noun',
      meaning: 'The biochemical emission of light by living organisms',
      contextSentence: 'More than seventy-five percent of organisms in this layer manufacture biological light.',
      sourceTestId: academicReading1.id,
      masteryLevel: 2,
      nextReviewAt: new Date(Date.now() - 3_600_000),
    },
    {
      word: 'mycelium',
      partOfSpeech: 'noun',
      meaning: 'The vegetative part of a fungus, consisting of branching thread-like hyphae',
      contextSentence: 'Materials engineers have turned to fungal mycelium as a biodegradable substitute.',
      sourceTestId: academicReading1.id,
      masteryLevel: 1,
      nextReviewAt: new Date(Date.now() - 7_200_000),
    },
    {
      word: 'chronotherapy',
      partOfSpeech: 'noun',
      meaning: 'Coordinating medical treatment schedules with circadian biological rhythms',
      contextSentence: 'Chronotherapy challenges the habit of prescribing medications at arbitrary mealtimes.',
      sourceTestId: academicReading1.id,
      masteryLevel: 4,
      nextReviewAt: addUtcCalendarDays(dateCtx.today, 7),
    },
  ];

  for (const v of vocabSeed) {
    await prisma.vocabularyItem.upsert({
      where: {
        userId_word: {
          userId: demoUser.id,
          word: v.word,
        },
      },
      update: v,
      create: {
        userId: demoUser.id,
        ...v,
      },
    });
  }

  await prisma.testBookmark.upsert({
    where: {
      userId_testId: {
        userId: demoUser.id,
        testId: academicReading1.id,
      },
    },
    update: {},
    create: {
      userId: demoUser.id,
      testId: academicReading1.id,
    },
  });

  const existingLedgerCount = await prisma.creditLedger.count({
    where: { userId: demoUser.id },
  });
  if (existingLedgerCount === 0) {
    await prisma.creditLedger.create({
      data: {
        userId: demoUser.id,
        delta: 12,
        reason: 'initial_pro_seed_grant',
      },
    });
  }

  console.info('[Seed] Completed successfully!');
  console.info(`  • Plans: ${freePlan.code}, ${proMonthlyPlan.code}, credits_15_pack`);
  console.info('  • Admin account: admin@bandwise.app / Bandwise123!');
  console.info('  • Demo Pro account: demo@bandwise.app / Bandwise123!');
  console.info('  • Demo Free account: student@bandwise.app / Bandwise123!');
  console.info(
    '  • Plus the built-in Academic Reading, Writing, Listening and Speaking samples',
  );
}

main()
  .catch((error) => {
    console.error('[Seed] Fatal error:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
