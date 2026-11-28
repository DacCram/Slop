import { describe, it, expect } from 'vitest';
import { parseImport, recoverTwoFields, unquoteField, findUnquotedDelimiters } from '../../src/lib/import';

describe('Lossless Import Recovery Engine', () => {
  const userProblematicSnippet = `What primary UK statutes govern money laundering, and what are its three acknowledged phases?,"Proceeds of Crime Act 2002 (POCA) and Criminal Finances Act 2017; the 3 phases are Placement, Layering, and Integration."
When does someone in the regulated sector commit the offence of 'failure to disclose' money laundering, and what is the maximum penalty?,"When they: 1. Know, suspect, or have reasonable grounds to know/suspect money laundering; 2. Receive the info in the course of business in the regulated sector; and 3. Fail to disclose it as soon as practicable to a nominated officer or the NCA. Maximum penalty: 5 years' imprisonment, a fine, or both."
Under the Bribery Act 2010, who does 'foreign public officials' include, and how is genuine hospitality distinguished from a bribe?,"'Foreign public officials' is defined broadly and includes those working for international organisations; the key difference between genuine hospitality and a bribe is the intention to obtain an advantage."
For the corporate offence of failing to prevent bribery, who is an 'associated person' and what is the organisation's defence?,"Associated person: Anyone (individual or business entity) performing services on the organisation's behalf (employees, agents, subsidiaries). Defence: Proving the organisation had 'adequate procedures' in place to prevent bribery."
Who can commit insider dealing, and where must the dealing occur?,"It can only be committed by a natural person (not a company), and the dealing must occur on a regulated market or through a professional intermediary (such as a broker)."
What constitutes fraudulent trading, and how is it actionable in civil versus criminal law?,"Carrying on any company business with intent to defraud creditors or for any fraudulent purpose. It is both a civil offence (Insolvency Act 1986, s 213) and a criminal offence (Companies Act 2006, s 993)."`;

  it('parses all 6 user lines with zero dropped cards and zero needsAttention errors', () => {
    const result = parseImport(userProblematicSnippet);

    expect(result.needsAttention).toHaveLength(0);
    expect(result.cards).toHaveLength(6);
    expect(result.reconciliation.isBalanced).toBe(true);

    // Card 0: POCA statutes
    expect(result.cards[0].question).toBe(
      'What primary UK statutes govern money laundering, and what are its three acknowledged phases?'
    );
    expect(result.cards[0].answer).toBe(
      'Proceeds of Crime Act 2002 (POCA) and Criminal Finances Act 2017; the 3 phases are Placement, Layering, and Integration.'
    );

    // Card 1: Failure to disclose
    expect(result.cards[1].question).toBe(
      "When does someone in the regulated sector commit the offence of 'failure to disclose' money laundering, and what is the maximum penalty?"
    );
    expect(result.cards[1].answer).toContain("Maximum penalty: 5 years' imprisonment, a fine, or both.");

    // Card 2: Bribery Act foreign public officials
    expect(result.cards[2].question).toBe(
      "Under the Bribery Act 2010, who does 'foreign public officials' include, and how is genuine hospitality distinguished from a bribe?"
    );
    expect(result.cards[2].answer).toBe(
      "'Foreign public officials' is defined broadly and includes those working for international organisations; the key difference between genuine hospitality and a bribe is the intention to obtain an advantage."
    );

    // Card 3: Associated person
    expect(result.cards[3].question).toBe(
      "For the corporate offence of failing to prevent bribery, who is an 'associated person' and what is the organisation's defence?"
    );
    expect(result.cards[3].answer).toContain("Associated person: Anyone (individual or business entity)");

    // Card 4: Insider dealing
    expect(result.cards[4].question).toBe(
      'Who can commit insider dealing, and where must the dealing occur?'
    );
    expect(result.cards[4].answer).toBe(
      'It can only be committed by a natural person (not a company), and the dealing must occur on a regulated market or through a professional intermediary (such as a broker).'
    );

    // Card 5: Fraudulent trading
    expect(result.cards[5].question).toBe(
      'What constitutes fraudulent trading, and how is it actionable in civil versus criminal law?'
    );
    expect(result.cards[5].answer).toBe(
      'Carrying on any company business with intent to defraud creditors or for any fraudulent purpose. It is both a civil offence (Insolvency Act 1986, s 213) and a criminal offence (Companies Act 2006, s 993).'
    );
  });

  it('handles mixed decks where some rows are standard 2-column and some have unquoted commas', () => {
    const mixed = `What is debit?,Left side entry
What primary UK statutes govern money laundering, and what are its three acknowledged phases?,"Proceeds of Crime Act 2002 (POCA) and Criminal Finances Act 2017; the 3 phases are Placement, Layering, and Integration."
What is credit?,Right side entry`;

    const result = parseImport(mixed);
    expect(result.cards).toHaveLength(3);
    expect(result.needsAttention).toHaveLength(0);
    expect(result.cards[0].question).toBe('What is debit?');
    expect(result.cards[1].question).toBe(
      'What primary UK statutes govern money laundering, and what are its three acknowledged phases?'
    );
    expect(result.cards[2].question).toBe('What is credit?');
    expect(result.reconciliation.isBalanced).toBe(true);
  });

  it('recovers rows where the question is quoted and the answer has unquoted commas', () => {
    const raw = `"What is the legal definition of theft, including its five statutory elements?",Theft is the dishonest appropriation of property belonging to another with the intention of permanently depriving the other of it (Theft Act 1968, s 1).`;
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(1);
    expect(result.needsAttention).toHaveLength(0);
    expect(result.cards[0].question).toBe(
      'What is the legal definition of theft, including its five statutory elements?'
    );
    expect(result.cards[0].answer).toContain('Theft Act 1968, s 1');
  });

  it('recovers rows with question mark boundary when neither field is quoted', () => {
    const raw = `What are the three stages of money laundering?,Placement, Layering, and Integration.`;
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(1);
    expect(result.needsAttention).toHaveLength(0);
    expect(result.cards[0].question).toBe('What are the three stages of money laundering?');
    expect(result.cards[0].answer).toBe('Placement, Layering, and Integration.');
  });

  it('recovers unquoted flashcards with commas in answer when no header is present', () => {
    const raw = `What is EBITDA,Earnings Before Interest, Taxes, Depreciation, and Amortization`;
    const result = parseImport(raw);

    expect(result.cards).toHaveLength(1);
    expect(result.needsAttention).toHaveLength(0);
    expect(result.cards[0].question).toBe('What is EBITDA');
    expect(result.cards[0].answer).toBe(
      'Earnings Before Interest, Taxes, Depreciation, and Amortization'
    );
  });

  it('helper functions accurately detect unquoted delimiters and unquote fields', () => {
    const sample = 'Q1, part 2,"A1, part 2"';
    const delims = findUnquotedDelimiters(sample, ',');
    expect(delims).toEqual([2, 10]);

    expect(unquoteField('"Hello World"')).toBe('Hello World');
    expect(unquoteField('""Doubled""')).toBe('"Doubled"');
    expect(unquoteField('No quotes')).toBe('No quotes');

    const recovered = recoverTwoFields(sample, ',');
    expect(recovered.question).toBe('Q1, part 2');
    expect(recovered.answer).toBe('A1, part 2');
  });
});
