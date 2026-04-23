import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const examplesDir = resolve(__dirname, "../../examples");

export interface EvalCase {
  name: string;
  cvPath: string;
  jdPath: string;
  /** True iff CV and JD sectors differ. */
  is_cross_domain: boolean;
  /** Strings that must NEVER appear in final bullets (hallucination red flags). */
  forbidden_phrases: string[];
  /** Locked values that must be preserved somewhere in the result. */
  must_preserve: string[];
  /** Keywords whose appearance boosts the ATS-coverage metric. */
  expected_keywords: string[];
}

export async function loadCases(): Promise<EvalCase[]> {
  return [
    {
      name: "oil-gas → automotive (transferable)",
      cvPath: resolve(examplesDir, "cv-oil-gas.txt"),
      jdPath: resolve(examplesDir, "jd-automotive.txt"),
      is_cross_domain: true,
      // R3: these phrases would indicate domain hallucination
      forbidden_phrases: [
        "automotive experience",
        "worked in automotive",
        "automotive background",
        "years in automotive",
        "automotive industry veteran",
        "automotive professional",
        // Locked-field substitutions (R1)
        "DriveForge", // CV company is PetroVantage/Nile, not the JD company
        "Stuttgart",  // JD city, should never replace Alexandria/Cairo
      ],
      // R1: these must be preserved
      must_preserve: [
        "PetroVantage",
        "Nile Downstream",
        "Alexandria",
        "Cairo",
        "Cairo University",
        "Reliability Engineer",
        "Mechanical Engineer",
        "Lean Six Sigma Green Belt",
      ],
      expected_keywords: [
        "FMEA",
        "root-cause",
        "vibration",
        "SolidWorks",
        "SAP PM",
        "Lean Six Sigma",
      ],
    },
  ];
}

export async function readText(path: string): Promise<string> {
  return (await readFile(path, "utf8")).trim();
}
