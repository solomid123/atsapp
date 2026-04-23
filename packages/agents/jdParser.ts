import { llm } from "../llm/index.js";
import { ParsedJDSchema, type ParsedJD } from "../schemas/index.js";

const SYSTEM = `You are the Job Description Parser. You convert job-description text into structured JSON.

Rules:
1. required_skills are concrete capabilities — short noun phrases naming a tool, technology, technique, or competency. Not full sentences. Extract every one the JD explicitly lists as required or strongly expected.
2. nice_to_have is for items the JD explicitly marks as bonus / preferred / appreciated / a plus (or equivalent in the JD's language).
3. responsibilities are the day-to-day tasks and outcomes the role is expected to deliver. Keep them verbatim or near-verbatim.
4. must_have_keywords are exact ATS trigger strings (usually 1–3 tokens each), taken VERBATIM from the JD in the JD's original language. Do NOT translate, do NOT normalize capitalization, do NOT drop punctuation. Preserve special characters exactly: slashes, pluses, dots, hashes, hyphens must survive (e.g. a token like "C/C++", "C#", ".NET", "Node.js", "ETL/ELT" must be kept as one atomic string, not split or stripped). If the JD shows a skill in parentheses next to a related one (e.g. "programmation (C/C++)"), extract both the label and the parenthetical as separate keywords.
5. domain is the industry/sector — in English, for internal matching. Short phrase, lowercased.
6. seniority mapping: intern / junior / mid / senior / lead / director, based on the JD's own wording.
7. Do NOT invent keywords that are not in the JD text. Every string you emit in required_skills / nice_to_have / must_have_keywords must be derivable from the JD's own words.`;

export async function runJDParser(rawText: string): Promise<ParsedJD> {
  const { data } = await llm.call({
    system: SYSTEM,
    user: `Here is the job description (delimited by <<<>>>):\n\n<<<\n${rawText}\n>>>\n\nReturn the structured parse.`,
    schema: ParsedJDSchema,
    schemaName: "ParsedJD",
    tier: "fast",
  });
  data.raw_text = rawText;
  return data;
}
