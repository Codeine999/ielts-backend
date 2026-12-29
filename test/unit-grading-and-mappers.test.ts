import { describe, expect, it } from 'bun:test';
import { gradeObjectiveAnswer } from '../src/common/utils/answer-grader.util';
import { evaluateWritingSubmission } from '../src/common/utils/rubric-grader.util';
import { convertIeltsWebReadingToCreateDto } from '../src/modules/tests/tests.mapper';

describe('Unit — ielts-web Reading Mapper & Smart Answer Grader', () => {
  it('converts ielts-web ReadingTest JSON into normalized CreateTestDto and validates evidence quotes', () => {
    const converted = convertIeltsWebReadingToCreateDto({
      id: 'sample-reading-1',
      kind: 'passage',
      title: 'Urban Rooftop Farming',
      module: 'Academic',
      minutes: 20,
      parts: [
        {
          id: 'P1',
          title: 'Passage 1',
          subtitle: 'Questions 1–2',
          texts: [
            {
              title: 'Rooftop Hydroponics',
              paragraphs: [
                {
                  id: 'A',
                  text: 'Hydroponic greenhouses installed atop commercial warehouses cut transport emissions by sixty percent.',
                },
              ],
            },
          ],
          sections: [
            {
              type: 'tfng',
              title: 'Questions 1',
              instruction: 'Choose TRUE, FALSE or NOT GIVEN.',
              questions: [
                {
                  n: 1,
                  text: 'Rooftop greenhouses reduce delivery emissions by more than half.',
                  answer: 'TRUE',
                  teach: {
                    evidence: {
                      text: 0,
                      paragraph: 0,
                      quote: 'cut transport emissions by sixty percent',
                    },
                    how: 'Compare more than half with sixty percent.',
                    think: '60% > 50% -> TRUE.',
                  },
                },
              ],
            },
            {
              type: 'input',
              title: 'Question 2',
              instruction: 'Complete the sentence below. Choose ONE WORD ONLY.',
              questions: [
                {
                  n: 2,
                  text: 'Greenhouses were built on top of commercial ___.',
                  answer: ['warehouses'],
                },
              ],
            },
          ],
        },
      ],
    });

    expect(converted.slug).toBe('sample-reading-1');
    expect(converted.skill).toBe('reading');
    expect(converted.module).toBe('academic');
    expect(converted.format).toBe('single_section');
    expect(converted.sections[0]?.passages?.[0]?.title).toBe('Rooftop Hydroponics');
    expect(converted.sections[0]?.questionGroups?.length).toBe(2);
    expect(converted.sections[0]?.questionGroups?.[0]?.questions[0]?.questionType).toBe(
      'True / False / Not Given',
    );
  });

  it('matches hyphenated and multi-answer ielts-web answers cleanly', () => {
    expect(
      gradeObjectiveAnswer('twenty three', {
        accepted: ['twenty-three', '23'],
      }),
    ).toBe(true);

    expect(
      gradeObjectiveAnswer('25 per cent', {
        answer: ['a quarter', '25%', '25 per cent'],
      }),
    ).toBe(true);
  });

  it('grades Writing Task 1 and Task 2 against section answerKey keyPoints and word count thresholds', () => {
    const richEssay = `The bar chart compares the percentage of renewable electricity generated in Norway, Denmark, Spain, and Poland between 2010 and 2025.

Overall, every country experienced an upward trend in renewable electricity share over the fifteen-year period. While Norway maintained the highest proportion throughout due to hydropower, Denmark achieved the sharpest surge driven by wind energy.

In 2010, Norway already produced 96% of its electricity from renewables and reached 98% by 2025. By contrast, Denmark started at 32% in 2010; however, its wind sector propelled renewable output to 81% by 2025. Meanwhile, Spain rose steadily from 33% to 56%.

Finally, Poland began lowest at 7% in 2010, yet quadrupled its renewable generation to 29% in 2025, narrowing the gap with western European nations.`;

    const result = evaluateWritingSubmission({
      essayText: richEssay,
      sectionNumber: 1,
      sectionAnswerKey: {
        minWords: 150,
        keyPoints: [
          'Overall upward trend in renewable electricity share',
          'Norway maintained the highest proportion hydropower',
          'Denmark surge wind energy 81%',
        ],
        sampleAnswer: 'Official Band 8.5 model report...',
      },
    });

    expect(result.bandScore).toBeGreaterThanOrEqual(6.0);
    expect(result.feedback.keyPointsMatched.length).toBe(3);
    expect(result.feedback.sampleAnswer).toBe('Official Band 8.5 model report...');
  });
});
